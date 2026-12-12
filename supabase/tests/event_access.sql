-- 開発環境で一括実行。イベントとすべてのテストユーザーをロールバックする。
begin;
insert into auth.users(id) values
  ('20000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000002'),
  ('20000000-0000-4000-8000-000000000003');

set local role anon;
do $$
begin
  begin
    perform public.create_event(gen_random_uuid(), '遠足', 'つばき');
    raise exception '未ログインでイベントを作成できた';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role authenticated;
do $$
declare
  event_key uuid := gen_random_uuid();
  code uuid;
begin
  perform set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000001', true);
  begin
    perform public.create_event(event_key, '　 ', 'つばき');
    raise exception '空白のイベント名が登録された';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.create_event(event_key, '遠足', repeat('あ', 25));
    raise exception '長すぎる名前が登録された';
  exception when invalid_parameter_value then null;
  end;
  perform public.create_event(event_key, ' 遠足 ', 'つばき');
  perform public.create_event(event_key, '遠足', 'つばき');
  select invite_code into strict code from public.events where id = event_key and title = '遠足';
  if code = event_key or (select count(*) from public.members) <> 1
     or (select count(*) from public.round_members) <> 1
     or (select count(*) from public.rounds where position = 1) <> 1 then
    raise exception '初期状態が不正';
  end if;
  perform set_config('atode.test_event', event_key::text, true);
  perform set_config('atode.test_code', code::text, true);
end;
$$;

reset role;
insert into public.rounds(event_id,name,position)
values (current_setting('atode.test_event')::uuid,'二次会',2);
set local role authenticated;
do $$
declare
  event_key uuid := current_setting('atode.test_event')::uuid;
  code uuid := current_setting('atode.test_code')::uuid;
begin
  perform set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true);
  if exists(select 1 from public.events) or exists(select 1 from public.invite_info(event_key))
     or not exists(select 1 from public.invite_info(code) where title = '遠足' and joined_id is null)
     or exists(select 1 from public.members) then
    raise exception '参加前の閲覧範囲が不正';
  end if;
  begin
    perform public.create_event(event_key, '遠足', 'つばき');
    raise exception 'イベントIDだけで参加できた';
  exception when unique_violation then null;
  end;
  begin
    perform public.join_event(event_key, 'はる');
    raise exception '無効な招待が通った';
  exception when raise_exception then
    if sqlerrm <> 'invalid_invite' then raise; end if;
  end;
  perform public.join_event(code, 'はる');
  perform public.join_event(code, 'はる');
  if (select version from public.events where id = event_key) is distinct from 2::bigint
     or (select count(*) from public.members) <> 2
     or (select count(*) from public.audit_logs) <> 2
     or (select joined_id from public.invite_info(code)) is distinct from event_key
     or (select count(*) from public.round_members rm join public.rounds r
        on r.event_id=rm.event_id and r.id=rm.round_id where r.position=2) <> 1
     or (select count(*) from public.round_members) <> 2 then
    raise exception '重複参加または参加した次会が不正';
  end if;
end;
$$;

reset role;
insert into public.members(event_id, seat, display_name)
  select current_setting('atode.test_event')::uuid, n, '参加者' || n from generate_series(3,20) n;
set local role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000003', true);
do $$
begin
  perform public.join_event(current_setting('atode.test_code')::uuid, 'あき');
  raise exception '満員でも参加できた';
exception when raise_exception then
  if sqlerrm <> 'event_full' then raise; end if;
end;
$$;
reset role;
update public.events set closed_at = now() where id = current_setting('atode.test_event')::uuid;
set local role authenticated;
do $$
begin
  perform public.join_event(current_setting('atode.test_code')::uuid, 'あき');
  raise exception '終了後に参加できた';
exception when raise_exception then
  if sqlerrm <> 'event_closed' then raise; end if;
end;
$$;
rollback;
