-- 開発用の空の Supabase で実行する。テスト用の行は最後にロールバックする。
begin;

insert into auth.users(id) values
  ('10000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000003');

do $$
declare
  first_event uuid := gen_random_uuid();
  other_event uuid := gen_random_uuid();
  first_round uuid := gen_random_uuid();
  second_round uuid := gen_random_uuid();
  group_a uuid := gen_random_uuid();
  payer uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  bill uuid := gen_random_uuid();
begin
  insert into public.events(id, title) values (first_event, 'A'), (other_event, 'B');
  insert into public.groups(event_id, id, name) values (first_event, group_a, '参加者');
  insert into public.members(event_id, id, user_id, display_name, seat, group_id)
    values (first_event, payer, '10000000-0000-4000-8000-000000000001', 'A1', 1, group_a),
           (first_event, guest, '10000000-0000-4000-8000-000000000002', 'A2', 2, null),
           (other_event, outsider, '10000000-0000-4000-8000-000000000003', 'B1', 1, null);
  insert into public.rounds(event_id, id, name, position)
    values (first_event, first_round, '一次会', 1), (first_event, second_round, '二次会', 2);
  insert into public.round_members(event_id, round_id, member_id)
    values (first_event, first_round, payer), (first_event, first_round, guest),
           (first_event, second_round, payer);
  insert into public.expenses(event_id, id, round_id, title, slot, total_yen, remainder_member_id)
    values (first_event, bill, first_round, '食事', 1, 3001, payer);
  insert into public.payments(event_id, round_id, expense_id, member_id, yen)
    values (first_event, first_round, bill, payer, 2001),
           (first_event, first_round, bill, guest, 1000);
  insert into public.allocations(event_id, round_id, expense_id, member_id, yen)
    values (first_event, first_round, bill, payer, 1501),
           (first_event, first_round, bill, guest, 1500);
  insert into public.audit_logs(event_id, actor_member_id, action, summary)
    values (first_event, payer, 'created', '食事を登録');

  set constraints all immediate;
  begin
    update public.allocations set yen = 0 where member_id = guest;
    raise exception '負担額の不一致を受け付けた';
  exception when check_violation then null;
  end;
  begin
    update public.payments set yen = 1 where member_id = payer;
    raise exception '立替額の不一致を受け付けた';
  exception when check_violation then null;
  end;
  begin
    update public.expenses set remainder_member_id = guest where id = bill;
    raise exception '最大立替者以外に端数を指定できた';
  exception when check_violation then null;
  end;
  begin
    insert into public.round_members(event_id, round_id, member_id)
      values (first_event, first_round, outsider);
    raise exception '別イベントの参加者が混入した';
  exception when foreign_key_violation then null;
  end;
  begin
    update public.members set seat = 21 where id = guest;
    raise exception '参加者の上限を超えた';
  exception when check_violation then null;
  end;
  begin
    update public.expenses set slot = 51 where id = bill;
    raise exception '会計の上限を超えた';
  exception when check_violation then null;
  end;
  update public.members set left_at = now() where id = guest;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
do $$
begin
  if (select count(*) from public.events) <> 1
    or (select count(*) from public.members) <> 2
    or (select count(*) from public.groups) <> 1
    or (select count(*) from public.rounds) <> 2
    or (select count(*) from public.round_members) <> 3
    or (select count(*) from public.expenses) <> 1
    or (select count(*) from public.audit_logs) <> 1
    or (select sum(yen) from public.allocations) is distinct from 3001::bigint
    or (select sum(yen) from public.payments) is distinct from 3001::bigint then
    raise exception '参加者の会計または退出者の過去の負担が不正';
  end if;
  begin
    perform user_id from public.members;
    raise exception '認証用 UUID を取得できた';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.expenses set total_yen = 1;
    raise exception 'ブラウザからの会計の直接変更を許可した';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
do $$
begin
  if exists(select 1 from public.events) or exists(select 1 from public.allocations) then
    raise exception '退出後もデータを閲覧できた';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $$
begin
  if (select count(*) from public.events where title = 'B') <> 1
    or exists(select 1 from public.events where title = 'A')
    or (select count(*) from public.members) <> 1
    or exists(select 1 from public.groups)
    or exists(select 1 from public.rounds)
    or exists(select 1 from public.round_members)
    or exists(select 1 from public.expenses)
    or exists(select 1 from public.payments)
    or exists(select 1 from public.allocations)
    or exists(select 1 from public.audit_logs) then
    raise exception '他のイベントのデータを閲覧できた';
  end if;
end;
$$;

set local role anon;
do $$
begin
  begin
    perform 1 from public.events;
    raise exception '未認証でイベントを閲覧できた';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
