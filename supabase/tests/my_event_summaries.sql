-- 開発用データベースでファイルごと実行する。テスト用の利用者や会計は残さない。
begin;
insert into auth.users(id) values
 ('60000000-0000-4000-8000-000000000001'),
 ('60000000-0000-4000-8000-000000000002'),
 ('60000000-0000-4000-8000-000000000003'),
 ('60000000-0000-4000-8000-000000000004');

set local role anon;
do $$
begin
  perform * from public.my_event_summaries();
  raise exception '未認証の一覧取得が許可された';
exception when insufficient_privilege then null;
end;
$$;

set local role authenticated;
do $$
declare
  e uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  invite uuid;
  a uuid;
  b uuid;
  first_round uuid;
  second_round uuid;
  item record;
  original_code text;
begin
  perform set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000001',true);
  perform public.create_event(e,'夕食会','そら');
  select * into strict item from public.my_event_summaries();
  if item.id<>e or item.closed or item.member_count<>1 or item.bill_count<>0
    or item.total_yen<>0 or item.my_net_yen<>0 or item.activity_at is null
    or to_jsonb(item) ?| array['invite_code','user_id','member_id','display_name','code_hash'] then
    raise exception '会計なしの一覧の表示項目が不正';
  end if;
  perform public.create_event(other_id,'夕食会','そら');
  select invite_code into strict invite from public.events where id=e;
  select id into strict first_round from public.rounds where event_id=e;
  a := public.my_member_id(e);

  perform set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000002',true);
  if exists(select from public.my_event_summaries()) then raise exception '参加前に閲覧できた'; end if;
  perform public.join_event(invite,'そら');
  b := public.my_member_id(e);
  perform public.save_expense(e,2,jsonb_build_object('id',gen_random_uuid(),'round_id',first_round,
    'title','食事代','total_yen',10000,'rounding_mode','nearest','rounding_unit',1,
    'remainder_member_id',null,'entries',jsonb_build_array(
      jsonb_build_object('member_id',a,'paid',7000,'weight',1,'fixed_yen',0,'yen',5000),
      jsonb_build_object('member_id',b,'paid',3000,'weight',1,'fixed_yen',0,'yen',5000))),false);
  second_round:=public.add_round(e,3,'二次会',array[a,b]);
  perform public.save_expense(e,4,jsonb_build_object('id',gen_random_uuid(),'round_id',second_round,
    'title','喫茶店','total_yen',2000,'rounding_mode','nearest','rounding_unit',1,
    'remainder_member_id',null,'entries',jsonb_build_array(
      jsonb_build_object('member_id',a,'paid',0,'weight',1,'fixed_yen',0,'yen',1000),
      jsonb_build_object('member_id',b,'paid',2000,'weight',1,'fixed_yen',0,'yen',1000))),false);
  select * into strict item from public.my_event_summaries();
  if item.id<>e or item.member_count<>2 or item.bill_count<>2 or item.total_yen<>12000
    or item.my_net_yen<>-1000 or item.closed then raise exception '支払う側の集計が不正'; end if;
  perform public.set_event_closed(e,5,true);
  select * into strict item from public.my_event_summaries();
  if not item.closed or item.activity_at is distinct from (select closed_at from public.events where id=e) then
    raise exception '終了日時が一致しない';
  end if;
  original_code:=public.issue_recovery_code(e,0);
  perform set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000001',true);
  if (select count(*) from public.my_event_summaries())<>2 or
     (select my_net_yen from public.my_event_summaries() where id=e)<>1000 then
     raise exception '同名イベントまたは受け取る側の集計が不正'; end if;
  perform set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000003',true);
  perform * from public.recover_member(invite,original_code);
  select * into strict item from public.my_event_summaries();
  if item.my_net_yen<>-1000 or not item.closed then raise exception '復旧後の一覧が不正'; end if;
  perform public.set_event_closed(e,7,false);
  if not exists (select from public.my_event_summaries() where not closed and my_net_yen=-1000) then
    raise exception '再開したイベントが見つからない'; end if;
  perform set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000002',true);
  if exists(select from public.my_event_summaries()) then raise exception '旧ブラウザに表示された'; end if;
  perform set_config('atode.test_event',e::text,true);
end;
$$;

reset role;
update public.members set left_at=clock_timestamp() where event_id=current_setting('atode.test_event')::uuid
  and user_id='60000000-0000-4000-8000-000000000003';
-- 過去に参加した103件を同じ作成日時で用意し、短時間の参加制限とは独立して検証する。
with seeded as (
  insert into public.events(title) select '会食'||n from generate_series(1,103) n returning id
), people as (
  insert into public.members(event_id,user_id,seat,display_name,joined_at)
    select id,'60000000-0000-4000-8000-000000000004',1,'はる',now()-interval '1 day'
    from seeded returning event_id,id
)
insert into public.audit_logs(event_id,actor_member_id,action,summary)
  select event_id,id,'event_created','イベントを作成しました' from people;
set local role authenticated;
do $$
declare
  cursor_id uuid;
  cursor_time timestamptz;
  combined integer;
begin
  perform set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000003',true);
  if exists(select from public.my_event_summaries()) then raise exception '退出者に表示された'; end if;
  perform set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000001',true);
  if not exists(select from public.my_event_summaries()
    where id=current_setting('atode.test_event')::uuid and member_count=1 and total_yen=12000) then
    raise exception '退出時に参加人数や過去の会計が不正'; end if;

  -- 同じ作成日時のイベントを複数ページで取得する。
  perform set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000004',true);
  if (select count(*) from public.my_event_summaries())<>101 then raise exception '取得上限が不正'; end if;
  select id,created_at into strict cursor_id,cursor_time from public.my_event_summaries()
    order by created_at desc,id desc offset 99 limit 1;
  select count(distinct id) into combined from (
    (select id from public.my_event_summaries() order by created_at desc,id desc limit 100)
    union all select id from public.my_event_summaries(cursor_time,cursor_id)
  ) list;
  if combined<>103 or (select count(*) from public.my_event_summaries(cursor_time,cursor_id))<>3 then
    raise exception 'ページの境界で重複または欠落がある'; end if;
end;
$$;
rollback;
