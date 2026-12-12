-- 空の開発用プロジェクトでファイル全体を実行する。
begin;
insert into auth.users(id) values
  ('30000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000002'),
  ('30000000-0000-4000-8000-000000000003');
set local role authenticated;
do $$
declare
  e uuid := gen_random_uuid();
  r uuid;
  r2 uuid;
  a uuid;
  b uuid;
  code uuid;
  bill jsonb;
  receipt uuid := gen_random_uuid();
begin
  perform set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000001',true);
  perform public.create_event(e,'忘年会','甲');
  a := public.my_member_id(e);
  select invite_code into strict code from public.events where id=e;
  select id into strict r from public.rounds where event_id=e;
  perform set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000002',true);
  perform public.join_event(code,'乙');
  b := public.my_member_id(e);
  perform public.set_groups(e,2,jsonb_build_object(a::text,'幹事',b::text,'一般'));
  if (select count(*) from public.groups where event_id=e)<>2 then raise exception 'group_error'; end if;

  bill := jsonb_build_object('id',receipt,'title','食事','round_id',r,'total_yen',10001,
    'rounding_unit',100,'rounding_mode','nearest','remainder_member_id',a,
    'entries',jsonb_build_array(
      jsonb_build_object('member_id',a,'paid',6000,'weight',2,'fixed_yen',0,'yen',6001),
      jsonb_build_object('member_id',b,'paid',4001,'weight',1,'fixed_yen',1000,'yen',4000)));
  perform public.save_expense(e,3,bill,false);
  if (select sum(yen) from public.payments where event_id=e)<>10001 or
     (select sum(yen) from public.allocations where event_id=e)<>10001 then
    raise exception 'sum_error';
  end if;
  begin
    perform public.save_expense(e,3,bill,true);
    raise exception 'stale_update_allowed';
  exception when raise_exception then
    if sqlerrm<>'event_changed' then raise; end if;
  end;
  begin
    perform public.save_expense(e,4,jsonb_set(bill,'{entries,0,yen}','6000'),true);
    raise exception 'bad_allocation_allowed';
  exception when raise_exception then
    if sqlerrm<>'allocation_mismatch' then raise; end if;
  end;
  begin
    perform public.save_expense(e,4,jsonb_set(bill,'{entries,1,member_id}',to_jsonb(a)),true);
    raise exception 'duplicate_participant_allowed';
  exception when raise_exception then
    if sqlerrm<>'invalid_participants' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000003',true);
  begin
    perform public.save_expense(e,4,bill,true);
    raise exception 'non_member_allowed';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000001',true);
  bill := jsonb_set(bill,'{entries,0,paid}','10001');
  bill := jsonb_set(bill,'{entries,1,paid}','0');
  perform public.save_expense(e,4,bill,true);
  if (select count(*) from public.payments where event_id=e)<>1 then raise exception 'old_payment'; end if;

  r2 := public.add_round(e,5,'二次会',array[a]);
  begin
    perform public.save_expense(e,6,bill||jsonb_build_object('id',gen_random_uuid(),'round_id',r2),false);
    raise exception 'non_attendee_allowed';
  exception when raise_exception then
    if sqlerrm<>'invalid_participants' then raise; end if;
  end;
  bill := bill || jsonb_build_object('round_id',r2,'id',gen_random_uuid(),
    'rounding_mode','ceil','entries',jsonb_build_array(
      jsonb_build_object('member_id',a,'paid',10001,'weight',1,'fixed_yen',0,'yen',10001)));
  perform public.save_expense(e,6,bill,false);
  if (select count(*) from public.expenses where event_id=e)<>2
    or (select sum(yen) from public.allocations where event_id=e and member_id=b)<>4000
    or (select version from public.events where id=e)<>7 then raise exception 'wrong_total'; end if;
  perform set_config('atode.test_event',e::text,true);
end;
$$;
reset role;
update public.events set closed_at=now() where id=current_setting('atode.test_event')::uuid;
set local role authenticated;
do $$
begin
  perform public.save_expense(current_setting('atode.test_event')::uuid,7,'{}',false);
  raise exception 'closed_update_allowed';
exception when raise_exception then
  if sqlerrm<>'event_closed' then raise; end if;
end;
$$;
rollback;
