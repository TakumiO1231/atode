-- 既存の招待リンクはそのまま。停止・再発行したイベントだけコードを入れ替える。
alter table public.events add column invite_paused boolean not null default false;

-- 新規作成と参加は必ず members に1行追加する。既存の参加・作成の再送は消費しない。
-- 同じ Wi-Fi から複数人が参加できるよう、認証された利用者ごとに直近1分を数える。
create function private.guard_new_member() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.user_id is null then return new; end if;
  -- join_event が対象イベントをロックし、既存メンバーか確認した後で実行される。
  if exists (select from public.events where id=new.event_id and invite_paused) then
    raise exception 'invite_paused';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('membership:'||new.user_id::text, 0));
  if exists (select from public.members where user_id=new.user_id
      and joined_at > clock_timestamp() - interval '1 minute' offset 9) then
    raise exception 'membership_limited';
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_new_member() from public, anon, authenticated;
create trigger guard_new_member before insert on public.members
  for each row execute function private.guard_new_member();

-- 参加前はイベント名と受付状況だけを返す。停止中も復旧コードを照合できる。
create function private.invite_status(p_code uuid)
returns table(title text, joined_id uuid, closed boolean, full_event boolean, paused boolean)
language sql stable security definer set search_path = '' as $$
  select e.title,
    case when exists (select from public.members m
      where m.event_id=e.id and m.user_id=auth.uid() and m.left_at is null)
      then e.id end,
    e.closed_at is not null,
    (select count(*) >= 20 from public.members m where m.event_id=e.id and m.left_at is null),
    e.invite_paused
  from public.events e where auth.uid() is not null and e.invite_code=p_code;
$$;

-- 旧クライアントでも停止中は新規参加フォームを出さない。
create or replace function private.invite_info(p_code uuid)
returns table(title text, joined_id uuid, closed boolean, full_event boolean)
language sql stable security invoker set search_path = '' as $$
  select i.title,i.joined_id,i.closed or i.paused,i.full_event from private.invite_status(p_code) i;
$$;

create function public.invite_status(p_code uuid)
returns table(title text, joined_id uuid, closed boolean, full_event boolean, paused boolean)
language sql stable security invoker set search_path = '' as $$
  select * from private.invite_status(p_code);
$$;

-- 作成時の履歴で幹事を特定する。再利用される座席や変更可能な表示名は使わない。
-- 終了中にも流出したリンクを無効化できる。会計の編集・再開権限とは独立させる。
create function private.change_invite(p_event uuid, p_version bigint, p_pause boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.my_member_id(p_event);
  target public.events%rowtype;
begin
  if actor is null or not exists (select from public.audit_logs
    where event_id=p_event and actor_member_id=actor and action='event_created') then
    raise exception 'organizer_only' using errcode='42501';
  end if;
  select * into strict target from public.events where id=p_event for update;
  if private.my_member_id(p_event) is distinct from actor then
    raise exception 'organizer_only' using errcode='42501';
  end if;
  if target.version is distinct from p_version then raise exception 'event_changed'; end if;
  if p_pause is null then raise exception 'invalid_invite_action'; end if;
  if p_pause and target.invite_paused then return; end if;
  -- 再発行の連打を制限しても、停止は常に可能にする。
  if not p_pause and exists (select from public.audit_logs where event_id=p_event
    and action='invite_renewed' and created_at > clock_timestamp() - interval '1 minute' offset 4) then
    raise exception 'invite_limited';
  end if;
  -- 停止中の新コードは参加済みの人の復旧専用。再開時にも必ず別コードを発行する。
  update public.events set invite_code=gen_random_uuid(), invite_paused=p_pause, version=version+1
    where id=p_event;
  insert into public.audit_logs(event_id,actor_member_id,action,summary)
    values(p_event,actor,case when p_pause then 'invite_paused' else 'invite_renewed' end,
      case when p_pause then '招待リンクを無効にして新規参加を停止しました'
           when target.invite_paused then '新しいリンクで招待を再開しました'
           else '招待リンクを再発行しました' end);
end;
$$;
create function public.change_invite(p_event uuid,p_version bigint,p_pause boolean)
returns void language sql security invoker set search_path = '' as $$
  select private.change_invite(p_event,p_version,p_pause);
$$;
revoke execute on function private.invite_status(uuid), public.invite_status(uuid),
  private.change_invite(uuid,bigint,boolean), public.change_invite(uuid,bigint,boolean)
  from public, anon, authenticated;
grant execute on function private.invite_status(uuid), public.invite_status(uuid),
  private.change_invite(uuid,bigint,boolean), public.change_invite(uuid,bigint,boolean)
  to authenticated;
