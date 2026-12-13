-- 空のテストDBのみ。既存の招待・会計・復旧の境界を維持する。
begin;
insert into auth.users(id) select ('70000000-0000-4000-8000-00000000000'||n)::uuid
  from generate_series(1,5) n;
do $$
begin
  if has_function_privilege('anon','public.invite_status(uuid)','execute')
    or has_function_privilege('anon','public.change_invite(uuid,bigint,boolean)','execute')
    or has_function_privilege('anon','private.change_invite(uuid,bigint,boolean)','execute')
    or has_function_privilege('authenticated','private.guard_new_member()','execute')
    or has_column_privilege('authenticated','public.events','invite_paused','update') then
    raise exception '招待管理の直接権限が不正';
  end if;
end;
$$;
set local role authenticated;
do $$
declare
  host text := '70000000-0000-4000-8000-000000000001';
  guest text := '70000000-0000-4000-8000-000000000002';
  other_user text := '70000000-0000-4000-8000-000000000003';
  moved text := '70000000-0000-4000-8000-000000000004';
  e uuid := gen_random_uuid();
  e2 uuid := gen_random_uuid();
  initial uuid;
  second uuid;
  recovery uuid;
  fresh uuid;
  other_link uuid;
  creator uuid;
  secret text;
  r record;
begin
  perform set_config('request.jwt.claim.sub',host,true);
  perform public.create_event(e,'忘年会','あき');
  perform public.create_event(e2,'忘年会','あき');
  select invite_code into strict initial from public.events where id=e;
  select invite_code into strict other_link from public.events where id=e2;
  creator := public.my_member_id(e);
  secret := public.issue_recovery_code(e,0);

  perform set_config('request.jwt.claim.sub',guest,true);
  perform public.join_event(initial,'あき');
  begin
    perform public.change_invite(e,2,true);
    raise exception '同名の参加者が停止できた';
  exception when insufficient_privilege then null; end;
  begin
    perform public.change_invite(e2,1,false);
    raise exception '未参加で再発行できた';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',host,true);
  perform public.change_invite(e,2,false);
  select invite_code into strict second from public.events where id=e and version=3 and not invite_paused;
  if second=initial or exists(select from public.invite_info(initial))
    or exists(select from public.invite_status(initial)) then raise exception '旧リンクで会を確認できた'; end if;
  begin
    perform public.change_invite(e,2,true);
    raise exception '古い状態で停止できた';
  exception when raise_exception then if sqlerrm<>'event_changed' then raise; end if; end;

  perform set_config('request.jwt.claim.sub',other_user,true);
  begin
    perform public.join_event(initial,'新しい人');
    raise exception '開いたままの旧招待で参加できた';
  exception when raise_exception then if sqlerrm<>'invalid_invite' then raise; end if; end;
  select * into strict r from public.invite_status(second);
  if r.joined_id is not null or r.paused or r.closed or r.full_event then
    raise exception '再発行先の参加状態が不正'; end if;

  perform set_config('request.jwt.claim.sub',host,true);
  perform public.change_invite(e,3,true);
  perform public.change_invite(e,4,true);
  select invite_code into strict recovery from public.events where id=e and version=4 and invite_paused;
  if recovery in (initial,second) or exists(select from public.invite_status(second))
    or (select invite_code from public.events where id=e2)<>other_link then
    raise exception '停止が別の会に波及、または旧リンクが残存'; end if;
  perform set_config('request.jwt.claim.sub',guest,true);
  if public.join_event(recovery,'同じ人') is distinct from e then raise exception '既存メンバーが戻れない'; end if;
  perform public.set_event_closed(e,4,true);
  perform public.set_event_closed(e,5,false);
  if not (select invite_paused from public.events where id=e) then raise exception '再開で招待が復活した'; end if;

  perform set_config('request.jwt.claim.sub',other_user,true);
  if not (select paused from public.invite_status(recovery)) or
    not (select closed from public.invite_info(recovery)) then raise exception '停止表示の不一致'; end if;
  begin
    perform public.join_event(recovery,'新しい人');
    raise exception '復旧専用リンクで参加できた';
  exception when raise_exception then if sqlerrm<>'invite_paused' then raise; end if; end;

  perform set_config('request.jwt.claim.sub',moved,true);
  select * into strict r from public.recover_member(initial,secret);
  if r.event_id is not null then raise exception '失効済み招待で復旧できた'; end if;
  select * into strict r from public.recover_member(recovery,secret);
  if r.event_id is distinct from e or public.my_member_id(e) is distinct from creator then
    raise exception '停止中に作成者を復旧できない'; end if;
  perform public.change_invite(e,7,false);
  select invite_code into strict fresh from public.events where id=e and version=8 and not invite_paused;
  if fresh in (initial,second,recovery) or exists(select from public.invite_status(recovery))
    or exists(select from public.audit_logs a where a.event_id=e and
      (a.summary||a.changes::text) ~ (initial::text||'|'||second::text||'|'||recovery::text||'|'||fresh::text))
    or (select count(*) from public.audit_logs where event_id=e and action in ('invite_paused','invite_renewed'))<>3
    then raise exception '招待の再開か変更履歴が不正'; end if;
  perform set_config('request.jwt.claim.sub',host,true);
  begin
    perform public.change_invite(e,8,false);
    raise exception '復旧元の端末に管理権限が残った';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',other_user,true);
  perform public.join_event(fresh,'新しい人');
  if (select count(*) from public.members where event_id=e)<>3 then raise exception '新招待での参加が不正'; end if;
  perform public.set_event_closed(e,9,true);
  perform set_config('request.jwt.claim.sub',moved,true);
  for v in 10..12 loop perform public.change_invite(e,v,false); end loop;
  begin
    perform public.change_invite(e,13,false);
    raise exception '再発行の制限が無効';
  exception when raise_exception then if sqlerrm<>'invite_limited' then raise; end if; end;
  perform public.change_invite(e,13,true);
  if not exists(select from public.events where id=e and invite_paused and closed_at is not null and version=14)
    then raise exception '上限時に停止できない、または勝手に再開した'; end if;
  perform set_config('atode.other_link',other_link::text,true);
end;
$$;

-- 正常な再送は枠を消費しない。同じ認証利用者の連続操作だけを制限する。
select set_config('request.jwt.claim.sub','70000000-0000-4000-8000-000000000005',true);
do $$
declare
  e uuid;
  code uuid := current_setting('atode.other_link')::uuid;
begin
  for k in 1..10 loop
    e := gen_random_uuid();
    perform public.create_event(e,'テスト','はる');
    perform public.create_event(e,'テスト','はる');
  end loop;
  begin
    perform public.create_event(gen_random_uuid(),'テスト','はる');
    raise exception '作成の回数制限が無効';
  exception when raise_exception then if sqlerrm<>'membership_limited' then raise; end if; end;
  begin
    perform public.join_event(code,'はる');
    raise exception '参加の回数制限が無効';
  exception when raise_exception then if sqlerrm<>'membership_limited' then raise; end if; end;
  if (select count(*) from public.events)<>10 then raise exception '失敗した会が残った'; end if;
end;
$$;
reset role;
update public.members set joined_at=clock_timestamp()-interval '61 seconds'
  where user_id='70000000-0000-4000-8000-000000000005';
set local role authenticated;
select public.join_event(current_setting('atode.other_link')::uuid,'はる');
rollback;
