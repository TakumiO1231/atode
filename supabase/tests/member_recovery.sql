-- 1ファイルを一括で実行。テスト用の本人情報やコードを結果に返さず、最後にすべて戻す。
begin;
insert into auth.users(id)
  select ('50000000-0000-4000-8000-00000000000'||i)::uuid from generate_series(1,6) as i;

set local role anon;
do $$
begin
  if has_function_privilege(current_user,'public.issue_recovery_code(uuid,integer)','execute')
    or has_function_privilege(current_user,'public.my_recovery_generation(uuid)','execute')
    or has_function_privilege(current_user,'public.recover_member(uuid,text)','execute') then
    raise exception '未認証ユーザーに復旧権限がある';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  first_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  a uuid;
  b uuid;
  invite uuid;
  stage uuid;
begin
  if has_table_privilege(current_user,'private.member_recovery','select')
    or has_table_privilege(current_user,'private.recovery_limits','select')
    or has_function_privilege(current_user,'private.rotate_recovery(uuid,uuid)','execute') then
    raise exception '参加者が直接コードや試行回数を操作できる';
  end if;
  perform set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000001',true);
  perform public.create_event(first_id,'遠足','はる');
  perform public.create_event(other_id,'昼食会','はる');
  select invite_code into strict invite from public.events where id=first_id;
  a:=public.my_member_id(first_id);
  select id into strict stage from public.rounds where event_id=first_id;
  if public.my_recovery_generation(first_id)<>0 then raise exception '初回発行前の状態が不正'; end if;
  perform set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000002',true);
  begin
    perform public.issue_recovery_code(first_id,0);
    raise exception '未参加者が発行できた';
  exception when insufficient_privilege then null;
  end;
  perform public.join_event(invite,'はる');
  b:=public.my_member_id(first_id);
  perform public.set_groups(first_id,2,jsonb_build_object(a::text,'先輩'));
  perform public.save_expense(first_id,3,jsonb_build_object('id',gen_random_uuid(),'round_id',stage,
    'title','入場料','total_yen',3000,'rounding_mode','nearest','rounding_unit',1,
    'remainder_member_id',null,'entries',jsonb_build_array(
      jsonb_build_object('member_id',a,'paid',3000,'weight',1,'fixed_yen',0,'yen',1500),
      jsonb_build_object('member_id',b,'paid',0,'weight',1,'fixed_yen',0,'yen',1500))),false);
  perform public.set_event_closed(first_id,4,true);
  perform set_config('atode.test_event',first_id::text,true);
  perform set_config('atode.test_other',other_id::text,true);
  perform set_config('atode.test_member',a::text,true);
  perform set_config('atode.test_second',b::text,true);
end;
$$;

reset role;
insert into public.members(event_id, seat, display_name)
  select current_setting('atode.test_event')::uuid,i,'参加者'||i from generate_series(3,20) as i;
set local role authenticated;
do $$
declare
  e uuid := current_setting('atode.test_event')::uuid;
  other_id uuid := current_setting('atode.test_other')::uuid;
  a uuid := current_setting('atode.test_member')::uuid;
  b uuid := current_setting('atode.test_second')::uuid;
  code1 text;
  code2 text;
  invite uuid;
  other_invite uuid;
  result record;
  next_code text;
begin
  perform set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000001',true);
  select invite_code into strict invite from public.events where id=e;
  select invite_code into strict other_invite from public.events where id=other_id;
  code1:=public.issue_recovery_code(e,0);
  if code1 is null or code1 !~ '^[A-HJ-NP-Z2-9]{30}$' or public.my_recovery_generation(e)<>1 then
    raise exception '初回発行が不正';
  end if;
  begin
    perform public.issue_recovery_code(e,0);
    raise exception '古い画面から上書きできた';
  exception when raise_exception then if sqlerrm<>'code_changed' then raise; end if; end;
  code2:=public.issue_recovery_code(e,1);
  if code1=code2 or public.my_recovery_generation(e)<>2 or
      (select version from public.events where id=e)<>5 then raise exception '再発行の状態が不正'; end if;

  perform set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000002',true);
  if public.my_recovery_generation(e)<>0 or
      exists (select from public.recover_member(invite,code2) where event_id is not null)
      or public.my_member_id(e) is distinct from b then raise exception '参加済みの別人を上書きできた'; end if;
  perform public.issue_recovery_code(e,0);
  perform set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000003',true);
  if exists (select from public.recover_member(invite,code1) where event_id is not null)
    or exists (select from public.recover_member(other_invite,code2) where event_id is not null)
    or exists (select from public.recover_member(e,code2) where event_id is not null)
    or exists (select from public.recover_member(invite,null) where event_id is not null)
    or exists (select from public.events) then raise exception '不正な照合が通った'; end if;

  -- 5回目が正しければ復旧可能。満員・終了済みでも参加枠を増やさない。
  select * into strict result from public.recover_member(invite,code2);
  next_code:=result.replacement_code;
  if result.event_id is distinct from e or result.limited or next_code is null or next_code=code2
    or public.my_member_id(e) is distinct from a or public.my_recovery_generation(e)<>3
    or not exists(select from public.members m join public.groups g on m.group_id=g.id where m.id=a
      and m.seat=1 and m.display_name='はる' and g.name='先輩')
    or (select count(*) from public.members)<>20
    or not exists(select from public.events where id=e and version=6 and closed_at is not null)
    or not exists(select from public.payments where member_id=a and yen=3000)
    or not exists(select from public.allocations where member_id=a and yen=1500)
    or not exists(select from public.audit_logs where actor_member_id=a and action='member_recovered')
    or not exists(select from public.audit_logs where actor_member_id=a and action='event_created')
    or exists(select from public.audit_logs l where to_jsonb(l)::text like any
        (array['%'||code1||'%','%'||code2||'%','%'||next_code||'%','%'||invite::text||'%']))
    then raise exception '復旧後の本人情報・履歴・会計・終了状態が不正'; end if;

  perform set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000001',true);
  if exists(select from public.events where id=e) or exists(select from public.audit_logs where event_id=e)
    or not exists(select from public.events where id=other_id)
    or public.my_member_id(e) is not null then raise exception '旧ブラウザの閲覧範囲が不正'; end if;
  begin
    perform public.set_event_closed(e,6,false);
    raise exception '旧ブラウザから編集できた';
  exception when insufficient_privilege then null; end;
  begin
    perform public.issue_recovery_code(e,3);
    raise exception '旧ブラウザから再発行できた';
  exception when insufficient_privilege then null; end;
  if exists(select from public.recover_member(invite,code2) where event_id is not null) then
    raise exception '使用済みコードの再利用が可能'; end if;

  perform set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000004',true);
  for i in 1..5 loop
    select * into strict result from public.recover_member(invite,'誤入力');
    if result.limited or result.event_id is not null or result.replacement_code is not null then
      raise exception '誤入力時の結果が不正'; end if;
  end loop;
  select * into strict result from public.recover_member(invite,next_code);
  if not result.limited or result.event_id is not null or result.replacement_code is not null then
    raise exception '回数制限が無効'; end if;
  perform set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000005',true);
  select * into strict result from public.recover_member(invite,next_code);
  if result.event_id is distinct from e or public.my_member_id(e) is distinct from a then
    raise exception '自動発行した新しいコードで復旧できない'; end if;
  perform public.set_event_closed(e,7,false);
  perform public.add_round(e,8,'二次会',array[a,b]);
end;
$$;
reset role;
do $$
begin
  if (select count(*) from private.member_recovery where event_id=current_setting('atode.test_event')::uuid
         and octet_length(code_hash)=32)<>2 then raise exception 'コードの保管形式が不正'; end if;
  update public.members set left_at=now() where id=current_setting('atode.test_member')::uuid;
  if exists(select from private.member_recovery where member_id=current_setting('atode.test_member')::uuid) then
    raise exception '退出者のコードが残っている'; end if;
  update private.recovery_limits set window_start=now()-interval '2 minutes'
    where user_id='50000000-0000-4000-8000-000000000004';
end;
$$;
set local role authenticated;
do $$
begin
  perform set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000004',true);
  if (select limited from public.recover_member(gen_random_uuid(),'誤入力')) then
    raise exception '制限時間経過後も試行できない'; end if;
end;
$$;
rollback;
