-- 1人あたりの固定額と、残額を分ける比率を会計ごとに記録する。
alter table public.expenses add column rounding_mode text not null default 'nearest'
  check (rounding_mode in ('floor','nearest','ceil'));
alter table public.allocations
  add column fixed_yen integer check (fixed_yen >= 0),
  add column weight integer check (weight between 0 and 10000);

-- 認証用 ID をブラウザに渡さず、自分の参加者 ID だけを返す。
create function private.my_member_id(p_event uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.members
    where event_id = p_event and user_id = auth.uid() and left_at is null;
$$;

-- どの参加者も編集可能。更新処理はイベント単位で直列化し、古い画面からの保存を防ぐ。
create function private.lock_event(p_event uuid, p_version bigint)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := private.my_member_id(p_event);
  target public.events%rowtype;
begin
  if actor is null then
    raise exception 'not_a_member' using errcode='42501';
  end if;
  select * into strict target from public.events where id = p_event for update;
  if target.closed_at is not null then raise exception 'event_closed'; end if;
  if target.version is distinct from p_version then raise exception 'event_changed'; end if;
  return actor;
end;
$$;

create function private.add_round(p_event uuid, p_version bigint, p_name text, p_members uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.lock_event(p_event, p_version);
  label text := btrim(p_name, E' \t\r\n　');
  next_id uuid;
begin
  if coalesce(length(label),0) not between 1 and 40 or label ~ '[[:cntrl:]]' then
    raise exception 'invalid_round';
  end if;
  if coalesce(cardinality(p_members),0) not between 1 and 20 or
    (select count(*) from public.members where event_id=p_event
      and id=any(p_members) and left_at is null) <> cardinality(p_members) then
    raise exception 'invalid_participants';
  end if;
  insert into public.rounds(event_id, name, position)
    select p_event, label, coalesce(max(position),0)+1 from public.rounds
      where event_id=p_event returning id into next_id;
  insert into public.round_members(event_id, round_id, member_id)
    select p_event, next_id, id from unnest(p_members) as id;
  insert into public.audit_logs(event_id, actor_member_id, action, summary)
    values (p_event, actor, 'round_created', label || 'を追加しました');
  update public.events set version=version+1 where id=p_event;
  return next_id;
end;
$$;

-- グループは一括入力用。所属の変更は確定済みの負担額に影響しない。
create function private.set_groups(p_event uuid, p_version bigint, p_groups jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.lock_event(p_event, p_version);
  item record;
  label text;
  target_group uuid;
begin
  if jsonb_typeof(p_groups) is distinct from 'object' or
    (select count(*) from jsonb_object_keys(p_groups)) not between 1 and 20 then
    raise exception 'invalid_groups';
  end if;
  for item in select * from jsonb_each(p_groups) loop
    if jsonb_typeof(item.value) <> 'string' then raise exception 'invalid_groups'; end if;
    label := btrim(item.value #>> '{}', E' \t\r\n　');
    if length(label)>24 or label ~ '[[:cntrl:]]' then raise exception 'invalid_groups'; end if;
    target_group := null;
    if label <> '' then
      select id into target_group from public.groups where event_id=p_event and name=label limit 1;
      if not found then
        insert into public.groups(event_id,name) values (p_event,label) returning id into target_group;
      end if;
    end if;
    update public.members set group_id=target_group
      where event_id=p_event and id=item.key::uuid and left_at is null;
    if not found then raise exception 'invalid_participants'; end if;
  end loop;
  insert into public.audit_logs(event_id,actor_member_id,action,summary)
    values (p_event,actor,'groups_changed','参加者のグループを更新しました');
  update public.events set version=version+1 where id=p_event;
end;
$$;

-- 入力額からサーバーで再計算する。固定額は丸めず、残額を比率で分けた部分だけを丸める。
create function private.calculate_expense(p_bill jsonb)
returns table(member_id uuid, paid integer, fixed_yen integer, weight integer, yen integer)
language plpgsql immutable security invoker set search_path = '' as $$
declare
  amount integer := (p_bill->>'total_yen')::integer;
  unit integer := (p_bill->>'rounding_unit')::integer;
  direction text := p_bill->>'rounding_mode';
  recipient uuid := (p_bill->>'remainder_member_id')::uuid;
  entries jsonb := p_bill->'entries';
  pay_sum bigint;
  base_sum bigint;
  shares bigint;
  max_paid integer;
  diff bigint;
  divisor bigint;
  offset_value bigint;
begin
  if amount is null or amount<=0 or unit is null or unit not in (1,100,500,1000)
     or direction is null or direction not in ('floor','nearest','ceil')
     or jsonb_typeof(entries) is distinct from 'array'
     or jsonb_array_length(entries) not between 1 and 20 then
    raise exception 'invalid_expense';
  end if;
  if exists (select 1 from jsonb_to_recordset(entries)
       as x(member_id uuid,paid integer,fixed_yen integer,weight integer,yen integer)
     where x.member_id is null or x.paid is null or x.paid<0
        or x.fixed_yen is null or x.fixed_yen<0 or x.weight is null
        or x.weight not between 0 and 10000 or x.yen is null or x.yen<0) then
    raise exception 'invalid_expense';
  end if;

  if (select count(distinct x.member_id) from jsonb_to_recordset(entries) as x(member_id uuid))
        <> jsonb_array_length(entries) then
    raise exception 'invalid_participants';
  end if;
  select sum(x.paid),sum(x.fixed_yen),sum(x.weight),max(x.paid)
    into pay_sum,base_sum,shares,max_paid
    from jsonb_to_recordset(entries) as x(paid integer,fixed_yen integer,weight integer);
  if pay_sum<>amount or base_sum>amount or (shares=0 and base_sum<>amount) then
    raise exception 'amount_mismatch';
  end if;
  divisor := greatest(shares,1)*unit;
  offset_value := case direction when 'floor' then 0 when 'ceil' then divisor-1 else divisor/2 end;
  select amount - sum(x.fixed_yen + (((amount-base_sum)*x.weight+offset_value)/divisor)*unit)
    into diff from jsonb_to_recordset(entries) as x(fixed_yen integer,weight integer);

  if diff<>0 and not exists (select 1 from jsonb_to_recordset(entries)
      as x(member_id uuid,paid integer,weight integer)
      where x.member_id=recipient and x.paid=max_paid and x.weight>0) then
    raise exception 'invalid_recipient';
  end if;
  if diff=0 and recipient is not null then raise exception 'invalid_recipient'; end if;

  for member_id, paid, fixed_yen, weight, yen in
    select x.member_id,x.paid,x.fixed_yen,x.weight,x.yen from jsonb_to_recordset(entries)
      as x(member_id uuid,paid integer,fixed_yen integer,weight integer,yen integer)
  loop
    if yen<fixed_yen or yen<>fixed_yen + (((amount-base_sum)*weight+offset_value)/divisor)*unit
        + (case when member_id=recipient then diff else 0 end) then
      raise exception 'allocation_mismatch';
    end if;
    return next;
  end loop;
end;
$$;

create function private.save_expense(p_event uuid,p_version bigint,p_bill jsonb,p_edit boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.lock_event(p_event, p_version);
  bill_id uuid := (p_bill->>'id')::uuid;
  stage_id uuid := (p_bill->>'round_id')::uuid;
  label text := btrim(p_bill->>'title', E' \t\r\n　');
  free_slot smallint;
  lines jsonb;
  row_data record;
begin
  if p_edit is null or bill_id is null or stage_id is null
    or jsonb_typeof(p_bill->'title') is distinct from 'string'
    or coalesce(length(label),0) not between 1 and 60 or label ~ '[[:cntrl:]]' then
    raise exception 'invalid_expense';
  end if;
  select jsonb_agg(to_jsonb(x)) into lines from private.calculate_expense(p_bill) x;
  if (select count(*) from public.round_members rm
      where rm.event_id=p_event and rm.round_id=stage_id and rm.member_id in
        (select (entry->>'member_id')::uuid from jsonb_array_elements(lines) entry))
     <> jsonb_array_length(lines) then
    raise exception 'invalid_participants';
  end if;

  if p_edit then
    update public.expenses set title=label,total_yen=(p_bill->>'total_yen')::integer,
      rounding_unit=(p_bill->>'rounding_unit')::smallint,rounding_mode=p_bill->>'rounding_mode',
      remainder_member_id=(p_bill->>'remainder_member_id')::uuid
      where event_id=p_event and id=bill_id and round_id=stage_id;
    if not found then raise exception 'expense_missing'; end if;
    -- 明細の置換も同一トランザクション内で行い、途中の金額は外部に見せない。
    delete from public.payments where event_id=p_event and round_id=stage_id and expense_id=bill_id;
    delete from public.allocations where event_id=p_event and round_id=stage_id and expense_id=bill_id;
  else
    select n into free_slot from generate_series(1,50) n
      where not exists (select 1 from public.expenses where event_id=p_event and slot=n)
      order by n limit 1;
    if free_slot is null then raise exception 'expense_limit'; end if;
    insert into public.expenses(event_id,id,round_id,title,slot,total_yen,rounding_unit,rounding_mode,remainder_member_id)
      values (p_event,bill_id,stage_id,label,free_slot,(p_bill->>'total_yen')::integer,
        (p_bill->>'rounding_unit')::smallint,p_bill->>'rounding_mode',(p_bill->>'remainder_member_id')::uuid);
  end if;

  for row_data in select * from jsonb_to_recordset(lines)
      as x(member_id uuid,paid integer,fixed_yen integer,weight integer,yen integer) loop
    if row_data.paid>0 then
      insert into public.payments(event_id,round_id,expense_id,member_id,yen)
        values(p_event,stage_id,bill_id,row_data.member_id,row_data.paid);
    end if;
    insert into public.allocations(event_id,round_id,expense_id,member_id,yen,fixed_yen,weight)
      values(p_event,stage_id,bill_id,row_data.member_id,row_data.yen,row_data.fixed_yen,row_data.weight);
  end loop;

  set constraints public.check_bill, public.check_payments, public.check_allocations immediate;
  set constraints public.check_bill, public.check_payments, public.check_allocations deferred;
  insert into public.audit_logs(event_id,actor_member_id,action,summary)
    values(p_event,actor,case when p_edit then 'expense_edited' else 'expense_created' end,
      label || '（' || (p_bill->>'total_yen') || '円）を' || case when p_edit then '編集' else '登録' end || 'しました');
  update public.events set version=version+1 where id=p_event;
  return bill_id;
end;
$$;

create function public.my_member_id(p_event uuid)
returns uuid language sql stable security invoker set search_path = '' as $$
  select private.my_member_id(p_event);
$$;
create function public.add_round(p_event uuid,p_version bigint,p_name text,p_members uuid[])
returns uuid language sql security invoker set search_path = '' as $$
  select private.add_round(p_event,p_version,p_name,p_members);
$$;
create function public.set_groups(p_event uuid,p_version bigint,p_groups jsonb)
returns void language sql security invoker set search_path = '' as $$
  select private.set_groups(p_event,p_version,p_groups);
$$;
create function public.save_expense(p_event uuid,p_version bigint,p_bill jsonb,p_edit boolean)
returns uuid language sql security invoker set search_path = '' as $$
  select private.save_expense(p_event,p_version,p_bill,p_edit);
$$;

revoke execute on function private.lock_event(uuid,bigint), private.calculate_expense(jsonb)
  from public,anon,authenticated;
revoke execute on function
  public.my_member_id(uuid), private.my_member_id(uuid),
  public.add_round(uuid,bigint,text,uuid[]), private.add_round(uuid,bigint,text,uuid[]),
  public.set_groups(uuid,bigint,jsonb), private.set_groups(uuid,bigint,jsonb),
  public.save_expense(uuid,bigint,jsonb,boolean), private.save_expense(uuid,bigint,jsonb,boolean)
  from public,anon,authenticated;
grant execute on function
  public.my_member_id(uuid), private.my_member_id(uuid),
  public.add_round(uuid,bigint,text,uuid[]), private.add_round(uuid,bigint,text,uuid[]),
  public.set_groups(uuid,bigint,jsonb), private.set_groups(uuid,bigint,jsonb),
  public.save_expense(uuid,bigint,jsonb,boolean), private.save_expense(uuid,bigint,jsonb,boolean)
  to authenticated;
