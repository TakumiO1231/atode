-- 全体を1回で実行し、テストデータを残さない。
begin;
insert into auth.users(id) values
  ('40000000-0000-4000-8000-000000000001'),
  ('40000000-0000-4000-8000-000000000002'),
  ('40000000-0000-4000-8000-000000000003');
set local role anon;
do $$
begin
  perform public.set_event_closed(gen_random_uuid(),1,true);
  raise exception '未認証で終了できた';
exception when insufficient_privilege then null;
end;
$$;

set local role authenticated;
do $$
declare
  e uuid := gen_random_uuid();
  invite uuid;
  r uuid;
  a uuid;
  b uuid;
  bill jsonb;
  delta jsonb;
begin
  perform set_config('request.jwt.claim.sub','40000000-0000-4000-8000-000000000001',true);
  perform public.create_event(e,'昼食会','そら');
  select invite_code into strict invite from public.events where id=e;
  select id into strict r from public.rounds where event_id=e;
  a:=public.my_member_id(e);
  perform set_config('request.jwt.claim.sub','40000000-0000-4000-8000-000000000002',true);
  perform public.join_event(invite,'そら');
  b:=public.my_member_id(e);
  perform public.set_groups(e,2,jsonb_build_object(b::text,'後輩'));
  if not exists(select from public.audit_logs where event_id=e and entry_no=3 and
    changes @> '[{"label":"そら（2）","before":"未設定","after":"「後輩」"}]') then
    raise exception 'グループの変更が不正';
  end if;
  bill:=jsonb_build_object('id',gen_random_uuid(),'round_id',r,'title','食事','total_yen',2000,
    'rounding_mode','nearest','rounding_unit',1,'remainder_member_id',null,
    'hidden_input','must_not_be_copied',
    'entries',jsonb_build_array(
      jsonb_build_object('member_id',a,'paid',2000,'weight',1,'fixed_yen',0,'yen',1000),
      jsonb_build_object('member_id',b,'paid',0,'weight',1,'fixed_yen',0,'yen',1000)));
  perform public.save_expense(e,3,bill,false);
  bill:=bill||jsonb_build_object('title','定食','total_yen',2400);
  bill:=jsonb_set(bill,'{entries,0,paid}','2400');
  bill:=jsonb_set(bill,'{entries,0,yen}','1200');
  bill:=jsonb_set(bill,'{entries,1,yen}','1200');
  perform public.save_expense(e,4,bill,true);
  select changes into strict delta from public.audit_logs
    where event_id=e and actor_member_id=b and entry_no=5 and action='expense_edited';
  if jsonb_array_length(delta)<>4 or not (delta @> '[{"label":"会計名","before":"食事","after":"定食"},
     {"label":"合計金額","before":"2,000円","after":"2,400円"},{"label":"そら（1）"},{"label":"そら（2）"}]') then
    raise exception '編集の差分が不正 %',delta;
  end if;
  if exists(select from public.audit_logs where event_id=e and
    (changes::text like '%must_not_be_copied%' or changes::text like '%'||invite::text||'%')) then
    raise exception '差分に不要な情報が含まれた';
  end if;

  -- 作成者以外が終了できる。金額と既存の参加権は保たれる。
  perform public.set_event_closed(e,5,true);
  if not exists(select from public.events where id=e and version=6 and closed_at is not null)
      or (select sum(yen) from public.allocations where event_id=e)<>2400
      or not exists(select from public.audit_logs where event_id=e and actor_member_id=b and entry_no=6 and action='event_closed')
      or public.join_event(invite,'同一端末')<>e then
    raise exception '終了状態が不正';
  end if;
  begin
    perform public.set_event_closed(e,6,true);
    raise exception '二重終了できた';
  exception when raise_exception then if sqlerrm<>'event_changed' then raise; end if; end;
  begin
    perform public.set_event_closed(e,5,false);
    raise exception '古い画面から再開できた';
  exception when raise_exception then if sqlerrm<>'event_changed' then raise; end if; end;
  begin
    perform public.set_event_closed(e,6,null);
    raise exception '未指定の状態で再開できた';
  exception when raise_exception then if sqlerrm<>'event_changed' then raise; end if; end;
  begin
    perform public.save_expense(e,6,bill,true);
    raise exception '終了後に会計を編集できた';
  exception when raise_exception then if sqlerrm<>'event_closed' then raise; end if; end;
  begin
    perform public.save_expense(e,6,bill,false);
    raise exception '終了後に会計を登録できた';
  exception when raise_exception then if sqlerrm<>'event_closed' then raise; end if; end;
  begin
    perform public.add_round(e,6,'二次会',array[b]);
    raise exception '終了後に次会を追加できた';
  exception when raise_exception then if sqlerrm<>'event_closed' then raise; end if; end;
  begin
    perform public.set_groups(e,6,jsonb_build_object(a::text,'新規'));
    raise exception '終了後にグループを編集できた';
  exception when raise_exception then if sqlerrm<>'event_closed' then raise; end if; end;
  if has_table_privilege('authenticated','public.audit_logs','insert')
     or has_table_privilege('authenticated','public.audit_logs','update')
     or has_table_privilege('authenticated','public.audit_logs','delete')
     or has_function_privilege('authenticated','private.bill_description(uuid, uuid)','execute') then
    raise exception '履歴の直接変更権限または内部関数の実行権限がある';
  end if;

  perform set_config('request.jwt.claim.sub','40000000-0000-4000-8000-000000000003',true);
  if exists(select from public.audit_logs where event_id=e) then raise exception '未参加で履歴が見えた'; end if;
  begin
    perform public.join_event(invite,'あき');
    raise exception '終了後に参加できた';
  exception when raise_exception then if sqlerrm<>'event_closed' then raise; end if; end;
  begin
    perform public.set_event_closed(e,6,false);
    raise exception '未参加で再開できた';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub','40000000-0000-4000-8000-000000000001',true);
  perform public.set_event_closed(e,6,false);
  perform public.save_expense(e,7,bill,true);
  perform public.add_round(e,8,'二次会',array[a]);
  if not exists(select from public.events where id=e and version=9 and closed_at is null)
      or not exists(select from public.audit_logs where event_id=e and actor_member_id=a and entry_no=7 and action='event_reopened')
      or not exists(select from public.audit_logs where event_id=e and entry_no=9 and changes @> '[{"label":"参加者","after":"そら（1）"}]')
      or (select count(*) from public.audit_logs where event_id=e)<>9 then
    raise exception '再開・再編集・履歴が不正';
  end if;
  perform set_config('request.jwt.claim.sub','40000000-0000-4000-8000-000000000003',true);
  perform public.join_event(invite,'あき');
  if (select count(*) from public.audit_logs where event_id=e)<>10 then raise exception '再開後の参加に失敗'; end if;
end;
$$;
rollback;
