-- 番号はイベントごとに付ける。他のイベントの更新数は公開しない。
alter table public.audit_logs
  add column entry_no bigint,
  add column changes jsonb not null default '[]'::jsonb check (jsonb_typeof(changes)='array'),
  alter column created_at set default clock_timestamp();

-- 移行前の要約はそのまま残す。過去に保存していない差分を推測しない。
with numbered as (
  select event_id,id,row_number() over(partition by event_id order by created_at,id) as n
    from public.audit_logs
)
update public.audit_logs a set entry_no=n.n from numbered n
  where a.event_id=n.event_id and a.id=n.id;
alter table public.audit_logs
  alter column entry_no set not null,
  add constraint history_order unique (event_id,entry_no);

-- 履歴の挿入はイベント作成時または親イベントの行ロックを取得した後だけ。
create function private.number_history()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  select coalesce(max(entry_no),0)+1 into new.entry_no
    from public.audit_logs where event_id=new.event_id;
  return new;
end;
$$;
create trigger number_history before insert on public.audit_logs
  for each row execute function private.number_history();

-- 確定した表示項目だけを比較する。入力JSONや認証情報を履歴にコピーしない。
create function private.audit_delta(previous jsonb, current_data jsonb)
returns jsonb language sql immutable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'label',coalesce(b.key,a.key),'before',a.value,'after',b.value)
      order by coalesce(b.key,a.key)), '[]'::jsonb)
  from jsonb_each_text(previous) a full join jsonb_each_text(current_data) b using(key)
  where a.value is distinct from b.value;
$$;

create function private.bill_description(p_event uuid,p_bill uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    '会の名前', r.name,
    '会計名', e.title,
    '合計金額', to_char(e.total_yen,'FM9,999,999,999') || '円',
    '端数処理', e.rounding_unit || '円単位・' ||
      case e.rounding_mode when 'floor' then '切り捨て' when 'ceil' then '切り上げ' else '四捨五入' end,
    '端数調整', coalesce(recipient.display_name || '（' || recipient.seat || '）','なし')
  ) || coalesce((
    select jsonb_object_agg(m.display_name || '（' || m.seat || '）',
      '立替 ' || to_char(coalesce(p.yen,0),'FM9,999,999,999') || '円・負担 ' ||
      to_char(coalesce(a.yen,0),'FM9,999,999,999') || '円' ||
      case when a.weight=0 and a.fixed_yen=0 then '（負担対象外）'
           when a.weight is not null then '（固定 ' || to_char(a.fixed_yen,'FM9,999,999,999') || '円、比率 ' || a.weight || '）'
           else '' end)
    from public.members m
    left join public.allocations a on a.event_id=m.event_id and a.member_id=m.id and a.expense_id=e.id
    left join public.payments p on p.event_id=m.event_id and p.member_id=m.id and p.expense_id=e.id
    where m.event_id=e.event_id and (a.member_id is not null or p.member_id is not null)
  ),'{}'::jsonb)
  from public.expenses e
  join public.rounds r on r.event_id=e.event_id and r.id=e.round_id
  left join public.members recipient on recipient.event_id=e.event_id and recipient.id=e.remainder_member_id
  where e.event_id=p_event and e.id=p_bill;
$$;

create function private.group_description(p_event uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_object_agg(m.display_name || '（' || m.seat || '）',coalesce('「' || g.name || '」','未設定')),'{}'::jsonb)
  from public.members m left join public.groups g on g.event_id=m.event_id and g.id=m.group_id
  where m.event_id=p_event and m.left_at is null;
$$;

revoke execute on function private.number_history(), private.audit_delta(jsonb,jsonb),
  private.bill_description(uuid,uuid), private.group_description(uuid)
  from public,anon,authenticated;

-- 終了・再開は全参加者が実行可能。切り替えではなく、希望の状態を明示して二重実行を防ぐ。
create function private.set_event_closed(p_event uuid,p_version bigint,p_closed boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.my_member_id(p_event);
  target public.events%rowtype;
begin
  if actor is null then raise exception 'not_a_member' using errcode='42501'; end if;
  select * into strict target from public.events where id=p_event for update;
  if private.my_member_id(p_event) is distinct from actor then
    raise exception 'not_a_member' using errcode='42501';
  end if;
  if p_closed is null or target.version is distinct from p_version
      or (target.closed_at is not null)=p_closed then
    raise exception 'event_changed';
  end if;
  insert into public.audit_logs(event_id,actor_member_id,action,summary)
    values (p_event,actor,case when p_closed then 'event_closed' else 'event_reopened' end,
      case when p_closed then 'イベントを終了しました' else 'イベントを再開しました' end);
  update public.events set version=version+1,
    closed_at=case when p_closed then clock_timestamp() else null end
    where id=p_event;
end;
$$;
create function public.set_event_closed(p_event uuid,p_version bigint,p_closed boolean)
returns void language sql security invoker set search_path = '' as $$
  select private.set_event_closed(p_event,p_version,p_closed);
$$;
revoke execute on function public.set_event_closed(uuid,bigint,boolean),private.set_event_closed(uuid,bigint,boolean)
  from public,anon,authenticated;
grant execute on function public.set_event_closed(uuid,bigint,boolean),private.set_event_closed(uuid,bigint,boolean)
  to authenticated;

create or replace function private.add_round(p_event uuid, p_version bigint, p_name text, p_members uuid[])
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
  insert into public.audit_logs(event_id, actor_member_id, action, summary, changes)
    select p_event, actor, 'round_created', label || 'を追加しました',
      private.audit_delta('{}',jsonb_build_object('参加者',string_agg(m.display_name || '（' || m.seat || '）','、' order by seat)))
      from public.members m where m.event_id=p_event and m.id=any(p_members);
  update public.events set version=version+1 where id=p_event;
  return next_id;
end;
$$;

create or replace function private.set_groups(p_event uuid, p_version bigint, p_groups jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.lock_event(p_event, p_version);
  previous jsonb := private.group_description(p_event);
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
  insert into public.audit_logs(event_id,actor_member_id,action,summary,changes)
    values (p_event,actor,'groups_changed','参加者のグループを更新しました',
      private.audit_delta(previous,private.group_description(p_event)));
  update public.events set version=version+1 where id=p_event;
end;
$$;

create or replace function private.save_expense(p_event uuid,p_version bigint,p_bill jsonb,p_edit boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.lock_event(p_event, p_version);
  bill_id uuid := (p_bill->>'id')::uuid;
  stage_id uuid := (p_bill->>'round_id')::uuid;
  label text := btrim(p_bill->>'title', E' \t\r\n　');
  previous jsonb := '{}'::jsonb;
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
    previous := private.bill_description(p_event,bill_id);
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
  insert into public.audit_logs(event_id,actor_member_id,action,summary,changes)
    values(p_event,actor,case when p_edit then 'expense_edited' else 'expense_created' end,
      label || '（' || to_char((p_bill->>'total_yen')::integer,'FM9,999,999,999') || '円）を' || case when p_edit then '編集' else '登録' end || 'しました',
      private.audit_delta(previous,private.bill_description(p_event,bill_id)));
  update public.events set version=version+1 where id=p_event;
  return bill_id;
end;
$$;
