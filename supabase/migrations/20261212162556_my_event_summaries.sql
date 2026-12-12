-- ホームには参加中のイベントの集計だけを返す。呼び出した本人の閲覧権限を使う。
-- 取得順は不変の作成日時とIDで固定し、更新や再開があっても次のページがずれないようにする。
create function public.my_event_summaries(
  p_before_created timestamptz default null,
  p_before_id uuid default null
)
returns table(
  id uuid, title text, created_at timestamptz, activity_at timestamptz, closed boolean,
  member_count integer, bill_count integer, total_yen bigint, my_net_yen bigint
)
language sql stable security invoker set search_path = '' as $$
  with page as materialized (
    select e.id,e.title,e.created_at,e.closed_at,private.my_member_id(e.id) as me
      from public.events e
     where (p_before_created is null and p_before_id is null)
        or (p_before_created is not null and p_before_id is not null
            and (e.created_at,e.id)<(p_before_created,p_before_id))
     order by e.created_at desc,e.id desc
     limit 101
  )
  select e.id,e.title,e.created_at,
         coalesce(e.closed_at,
           (select max(a.created_at) from public.audit_logs a where a.event_id=e.id),
           e.created_at),
         e.closed_at is not null,
         (select count(m.id)::integer from public.members m
           where m.event_id=e.id and m.left_at is null),
         bills.n,bills.total,
         coalesce((select sum(p.yen) from public.payments p
                    where p.event_id=e.id and p.member_id=e.me),0)
         - coalesce((select sum(a.yen) from public.allocations a
                      where a.event_id=e.id and a.member_id=e.me),0)
    from page e
    -- 立替と負担を別々に集計して、複数人で立て替えた会計の二重計上を防ぐ。
    cross join lateral (
      select count(*)::integer as n,coalesce(sum(x.total_yen),0) as total
        from public.expenses x where x.event_id=e.id
    ) bills
   where e.me is not null
   order by e.created_at desc,e.id desc;
$$;
revoke execute on function public.my_event_summaries(timestamptz,uuid)
  from public,anon,authenticated;
grant execute on function public.my_event_summaries(timestamptz,uuid)
  to authenticated;
