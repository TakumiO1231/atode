-- 空のテスト用DBでのみ実行。未参加から参加、解除、再参加まで同じ明細を使う。
begin;
insert into auth.users(id) select ('80000000-0000-4000-8000-00000000000'||n)::uuid
  from generate_series(1,4) n;
do $$
begin
  if has_column_privilege('authenticated','public.members','claim_key','select')
    or has_column_privilege('authenticated','public.members','registration','update')
    or has_function_privilege('anon','public.invite_options(uuid)','execute')
    or has_function_privilege('anon','private.claim_member(uuid,uuid)','execute')
    or has_function_privilege('authenticated','private.lock_organizer(uuid,bigint)','execute')
    then raise exception '招待を経由しない直接権限がある'; end if;
end;
$$;
set local role authenticated;
do $$
declare
  host text := '80000000-0000-4000-8000-000000000001';
  guest text := '80000000-0000-4000-8000-000000000002';
  other_user text := '80000000-0000-4000-8000-000000000003';
  late_user text := '80000000-0000-4000-8000-000000000004';
  e uuid := gen_random_uuid();
  e2 uuid := gen_random_uuid();
  creator uuid;
  person uuid;
  r uuid;
  code uuid;
  other_code uuid;
  choices1 jsonb;
  k uuid;
  new_key uuid;
  secret text;
  info record;
begin
  perform set_config('request.jwt.claim.sub',host,true);
  perform public.create_event(e,'忘年会','幹事');
  perform public.create_event(e2,'忘年会','幹事');
  creator := public.my_member_id(e);
  select invite_code into strict code from public.events where id=e;
  select invite_code into strict other_code from public.events where id=e2;
  select id into strict r from public.rounds where event_id=e;
  begin
    perform public.add_pending_members(e,1,array['けんた','　']);
    raise exception '一部の名前だけが保存された';
  exception when raise_exception then if sqlerrm<>'invalid_member_name' then raise; end if; end;
  perform public.add_pending_members(e,1,array[' けんた ']);
  select id into strict person from public.members where event_id=e and registration='pending';
  perform public.set_groups(e,2,jsonb_build_object(creator::text,'幹事',person::text,'一般'));
  perform public.save_expense(e,3,jsonb_build_object('id',gen_random_uuid(),'title','食事',
    'round_id',r,'total_yen',12000,'rounding_unit',1,'rounding_mode','nearest',
    'remainder_member_id',null,'entries',jsonb_build_array(
      jsonb_build_object('member_id',creator,'paid',0,'weight',1,'fixed_yen',0,'yen',6000),
      jsonb_build_object('member_id',person,'paid',12000,'weight',1,'fixed_yen',0,'yen',6000))),false);

  perform set_config('request.jwt.claim.sub',guest,true);
  select choices into strict choices1 from public.invite_options(code);
  k := (choices1->0->>'key')::uuid;
  if k is null or k=person or choices1<>jsonb_build_array(jsonb_build_object('key',k,'name','けんた'))
    or exists(select from public.members where event_id=e)
    or exists(select from public.expenses where event_id=e) then
    raise exception '招待で閲覧可能な範囲が不正'; end if;
  begin
    perform public.claim_member(other_code,k);
    raise exception '別のイベントの選択肢で合流できた';
  exception when raise_exception then if sqlerrm<>'claim_unavailable' then raise; end if; end;
  if public.claim_member(code,k) is distinct from e then raise exception '合流失敗'; end if;
  perform public.claim_member(code,k);
  if public.my_member_id(e) is distinct from person
    or not exists(select from public.events where id=e and version=5)
    or not exists(select from public.members where id=person and group_id is not null and registration='claimed')
    or not exists(select from public.payments where member_id=person and yen=12000)
    or not exists(select from public.allocations where member_id=person and yen=6000) then
    raise exception '合流時の会計かグループが不正'; end if;
  begin
    perform public.add_pending_members(e,5,array['他の人']);
    raise exception '参加者が事前追加できた';
  exception when insufficient_privilege then null; end;
  begin
    perform public.release_member(e,5,person);
    raise exception '参加者が解除できた';
  exception when insufficient_privilege then null; end;
  secret := public.issue_recovery_code(e,0);
  perform set_config('request.jwt.claim.sub',other_user,true);
  if (select choices from public.invite_options(code))<>'[]'::jsonb then
    raise exception '使用済みの名前が表示された'; end if;
  begin
    perform public.claim_member(code,k);
    raise exception '合流済みの人を二重に選べた';
  exception when raise_exception then if sqlerrm<>'claim_unavailable' then raise; end if; end;

  perform set_config('request.jwt.claim.sub',host,true);
  begin
    perform public.release_member(e,5,creator);
    raise exception '直接参加した人を解除できた';
  exception when raise_exception then if sqlerrm<>'release_unavailable' then raise; end if; end;
  perform public.release_member(e,5,person);
  perform set_config('request.jwt.claim.sub',guest,true);
  if public.my_member_id(e) is not null or exists(select from public.expenses where event_id=e)
    then raise exception '解除後も閲覧可能'; end if;
  select * into strict info from public.recover_member(code,secret);
  if info.event_id is not null then raise exception '解除前の復旧コードが有効'; end if;
  begin
    perform public.claim_member(code,k);
    raise exception '解除前の画面から参加できた';
  exception when raise_exception then if sqlerrm<>'claim_unavailable' then raise; end if; end;

  perform set_config('request.jwt.claim.sub',host,true);
  perform public.add_pending_members(e,6,array['ゆうき','ゆうき'] ||
    array(select '追加'||n from generate_series(1,16) n));
  begin
    perform public.add_pending_members(e,24,array['超過']);
    raise exception '21人目を追加できた';
  exception when raise_exception then if sqlerrm<>'event_full' then raise; end if; end;
  perform public.change_invite(e,24,true);
  if exists(select from public.invite_options(code)) then raise exception '旧リンクで閲覧できた'; end if;
  select invite_code into strict code from public.events where id=e;
  perform set_config('request.jwt.claim.sub',other_user,true);
  if (select choices from public.invite_options(code))<>'[]'::jsonb then raise exception '停止中に表示'; end if;
  begin
    perform public.claim_member(code,k);
    raise exception '停止中に選択できた';
  exception when raise_exception then if sqlerrm<>'invite_paused' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',host,true);
  perform public.change_invite(e,25,false);
  select invite_code into strict code from public.events where id=e;
  perform set_config('request.jwt.claim.sub',other_user,true);
  select * into strict info from public.invite_options(code);
  new_key := (info.choices->0->>'key')::uuid;
  if not info.full_event or jsonb_array_length(info.choices)<>19 or new_key=k
    or info.choices->1->>'name'<>'ゆうき（3）' or info.choices->2->>'name'<>'ゆうき（4）' then
    raise exception '満員時の候補か同名の区別が不正'; end if;
  perform public.claim_member(code,new_key);
  if public.my_member_id(e) is distinct from person
    or (select count(*) from public.members where event_id=e)<>20
    or not exists(select from public.payments where member_id=person and yen=12000)
    or not exists(select from public.allocations where member_id=person and yen=6000) then
    raise exception '満員時の再合流で明細の引き継ぎに失敗'; end if;
  begin
    perform public.claim_member(code,(info.choices->1->>'key')::uuid);
    raise exception '参加済みの人が別の名前を選択できた';
  exception when raise_exception then if sqlerrm<>'already_joined' then raise; end if; end;
  perform public.set_event_closed(e,27,true);
  perform set_config('request.jwt.claim.sub',late_user,true);
  if (select choices from public.invite_options(code))<>'[]'::jsonb then raise exception '終了後に表示'; end if;
  begin
    perform public.claim_member(code,(info.choices->1->>'key')::uuid);
    raise exception '終了後に選択できた';
  exception when raise_exception then if sqlerrm<>'event_closed' then raise; end if; end;
end;
$$;
rollback;
