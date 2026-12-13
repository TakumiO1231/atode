-- 幹事は両方に参加し、他の二人は異なるイベントに一つずつ参加する。
begin;
insert into auth.users(id) values
  ('70000000-0000-4000-8000-000000000001'),
  ('70000000-0000-4000-8000-000000000002'),
  ('70000000-0000-4000-8000-000000000003');

set local role anon;
do $$
begin
  perform public.add_round_with_expense(null,null,null,null,null);
  raise exception '未認証で実行できた';
exception when insufficient_privilege then null;
end;
$$;

set local role authenticated;
do $$
declare
  dinner uuid := gen_random_uuid();
  trip uuid := gen_random_uuid();
  dinner_invite uuid;
  trip_invite uuid;
  a uuid;
  b uuid;
  bill jsonb;
  saved uuid;
  logs_before integer;
begin
  perform set_config('request.jwt.claim.sub','70000000-0000-4000-8000-000000000001',true);
  perform public.create_event(dinner,'忘年会','幹事');
  perform public.create_event(trip,'旅行','幹事');
  select invite_code into strict dinner_invite from public.events where id=dinner;
  select invite_code into strict trip_invite from public.events where id=trip;
  a := public.my_member_id(dinner);

  perform set_config('request.jwt.claim.sub','70000000-0000-4000-8000-000000000002',true);
  perform public.join_event(dinner_invite,'れん');
  b := public.my_member_id(dinner);
  if (select count(*) from public.my_event_summaries())<>1 or
     exists(select from public.events where id=trip) then
    raise exception '別のイベントを閲覧できた';
  end if;
  bill := jsonb_build_object('id',gen_random_uuid(),'round_id',gen_random_uuid(),
    'title','二次会 1件目','total_yen',6000,'rounding_mode','nearest','rounding_unit',1,
    'remainder_member_id',null,'entries',jsonb_build_array(
      jsonb_build_object('member_id',a,'paid',6000,'weight',1,'fixed_yen',0,'yen',3000),
      jsonb_build_object('member_id',b,'paid',0,'weight',1,'fixed_yen',0,'yen',3000)));
  select count(*) into logs_before from public.audit_logs where event_id=dinner;
  begin
    perform public.add_round_with_expense(dinner,2,'二次会',array[a],bill);
    raise exception '対象外の人が負担できた';
  exception when raise_exception then
    if sqlerrm <> 'invalid_participants' then raise; end if;
  end;
  if (select count(*) from public.rounds where event_id=dinner)<>1 or
     (select count(*) from public.audit_logs where event_id=dinner)<>logs_before or
     (select version from public.events where id=dinner)<>2 then
    raise exception '保存失敗後に会・履歴・更新が残った';
  end if;
  saved := public.add_round_with_expense(dinner,2,'二次会',array[a,b],bill);
  if not exists(select from public.rounds r join public.expenses x
        on r.event_id=x.event_id and r.id=x.round_id
        where r.event_id=dinner and r.position=2 and x.id=saved and x.total_yen=6000)
     or (select my_net_yen from public.my_event_summaries() where id=dinner)<>-3000
     or (select count(*) from public.audit_logs where event_id=dinner)<>logs_before+2 then
    raise exception '会と会計の一括保存・履歴・精算に失敗';
  end if;
  begin
    perform public.add_round_with_expense(dinner,2,'二次会',array[a,b],bill);
    raise exception '古い入力が重複登録された';
  exception when raise_exception then
    if sqlerrm <> 'event_changed' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub','70000000-0000-4000-8000-000000000003',true);
  perform public.join_event(trip_invite,'れん');
  if (select count(*) from public.my_event_summaries())<>1 or
     exists(select from public.my_event_summaries() where id=dinner) or
     exists(select from public.expenses where event_id=dinner) or
     exists(select from public.members where event_id=dinner) or
     exists(select from public.audit_logs where event_id=dinner) then
    raise exception '別のイベントの一覧・明細・参加者・履歴を閲覧できた';
  end if;
  begin
    perform public.add_round_with_expense(dinner,4,'三次会',array[a,b],bill);
    raise exception '未参加のイベントに登録できた';
  exception when insufficient_privilege then null;
  end;
  perform public.join_event(dinner_invite,'そら');
  if (select count(*) from public.my_event_summaries())<>2 or
     (select my_net_yen from public.my_event_summaries() where id=dinner)<>0 or
     (select count(*) from public.expenses where event_id=dinner)<>1 then
    raise exception '途中参加後の履歴または負担額が不正';
  end if;
  perform public.set_event_closed(dinner,5,true);
  begin
    perform public.add_round_with_expense(dinner,6,'三次会',array[a,b],bill);
    raise exception '終了後に登録できた';
  exception when raise_exception then
    if sqlerrm <> 'event_closed' then raise; end if;
  end;
end;
$$;
rollback;
