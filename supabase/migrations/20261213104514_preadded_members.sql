-- user_id はアカウント削除時にも null になるため、明示的に追加した人だけを候補にする。
alter table public.members
  add column registration text not null default 'direct',
  add column claim_key uuid,
  add constraint member_registration check (
    (registration='direct' and claim_key is null) or
    (registration='pending' and claim_key is not null and user_id is null) or
    (registration='claimed' and claim_key is not null)
  );
grant select (registration) on public.members to authenticated;

-- 事前追加の人数ではなく、実際に参加した人を既存の制限に含める。
create trigger guard_member_claim before update of user_id on public.members
  for each row when (old.registration='pending' and new.registration='claimed')
  execute function private.guard_new_member();

-- 権限の再確認、終了・競合チェックは会計と同じイベントロックの下で行う。
create function private.lock_organizer(p_event uuid, p_version bigint) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := private.lock_event(p_event,p_version);
begin
  if not exists (select from public.audit_logs where event_id=p_event
      and actor_member_id=actor and action='event_created') then
    raise exception 'organizer_only' using errcode='42501';
  end if;
  return actor;
end;
$$;

create function private.add_pending_members(p_event uuid, p_version bigint, p_names text[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.lock_organizer(p_event,p_version);
  current_round uuid;
  free_seats smallint[];
  participant uuid;
  n integer := cardinality(p_names);
  member_name text;
begin
  if n is null or n not between 1 and 19 or array_ndims(p_names)<>1 then
    raise exception 'invalid_member_name';
  end if;
  select array(select s::smallint from generate_series(1,20) s
    where not exists (select from public.members where event_id=p_event and seat=s and left_at is null)
    order by s) into free_seats;
  if n>cardinality(free_seats) then raise exception 'event_full'; end if;
  select id into strict current_round from public.rounds where event_id=p_event
    order by position desc limit 1;

  for i in 1..n loop
    member_name := btrim(p_names[i], E' \t\r\n　');
    if coalesce(length(member_name),0) not between 1 and 24 or member_name ~ '[[:cntrl:]]' then
      raise exception 'invalid_member_name';
    end if;
    insert into public.members(event_id, display_name, seat, registration, claim_key)
      values(p_event, member_name, free_seats[i], 'pending', gen_random_uuid())
      returning id into participant;
    insert into public.round_members(event_id,round_id,member_id)
      values(p_event,current_round,participant);
    insert into public.audit_logs(event_id,actor_member_id,action,summary)
      values(p_event,actor,'member_added',member_name||'さんを追加しました');
  end loop;
  -- 人数と版の差で会計の入力中に起きた合流を判定できるようにする。
  update public.events set version=version+n where id=p_event;
end;
$$;

-- 既存の招待確認 RPC はそのまま残す。候補には表示名とこの選択専用の値だけを返す。
create function private.invite_options(p_code uuid)
returns table(title text, joined_id uuid, closed boolean, full_event boolean, paused boolean, choices jsonb)
language sql stable security definer set search_path = '' as $$
  select i.*, case when i.joined_id is not null or i.closed or i.paused then '[]'::jsonb
    else coalesce((
      select jsonb_agg(jsonb_build_object(
        'key',m.claim_key,
        'name',m.display_name || case when exists (select from public.members other
          where other.event_id=m.event_id and other.left_at is null and other.id<>m.id
            and other.display_name=m.display_name) then '（'||m.seat||'）' else '' end
      ) order by m.seat)
      from public.members m where m.event_id=e.id and m.registration='pending' and m.left_at is null
    ),'[]'::jsonb) end
  from private.invite_status(p_code) i join public.events e on e.invite_code=p_code
  where auth.uid() is not null;
$$;

create function private.claim_member(p_code uuid, p_key uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  target public.events%rowtype;
  person public.members%rowtype;
begin
  if caller is null then raise exception 'authentication_required' using errcode='42501'; end if;
  select * into target from public.events where invite_code=p_code for update;
  if not found then raise exception 'invalid_invite'; end if;
  if target.invite_paused then raise exception 'invite_paused'; end if;
  if target.closed_at is not null then raise exception 'event_closed'; end if;
  select * into person from public.members where event_id=target.id and claim_key=p_key and left_at is null for update;
  if not found then raise exception 'claim_unavailable'; end if;
  -- 同じ本人による再送は成功。ほかの参加者への切り替えは許さない。
  if person.registration='claimed' and person.user_id=caller then return target.id; end if;
  if person.registration<>'pending' or person.user_id is not null then
    raise exception 'claim_unavailable';
  end if;
  if exists (select from public.members where event_id=target.id and user_id=caller) then
    raise exception 'already_joined';
  end if;
  -- 満員でも選択可能。既存の参加者 ID、立替、負担、グループ、各会の出欠を引き継ぐ。
  update public.members set user_id=caller, registration='claimed', joined_at=clock_timestamp()
    where event_id=target.id and id=person.id;
  insert into public.audit_logs(event_id,actor_member_id,action,summary)
    values(target.id,person.id,'member_claimed','登録済みの名前で参加しました');
  update public.events set version=version+1 where id=target.id;
  return target.id;
end;
$$;

create function private.release_member(p_event uuid, p_version bigint, p_member uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.lock_organizer(p_event,p_version);
  member_name text;
begin
  update public.members set user_id=null, registration='pending', claim_key=gen_random_uuid()
    where event_id=p_event and id=p_member and id<>actor and registration='claimed' and left_at is null
    returning display_name into member_name;
  if not found then raise exception 'release_unavailable'; end if;
  -- 誤って選んだ人が保存した復旧コードや古い確認画面では再取得できない。
  delete from private.member_recovery where event_id=p_event and member_id=p_member;
  insert into public.audit_logs(event_id,actor_member_id,action,summary)
    values(p_event,actor,'member_released',member_name||'さんを未参加に戻しました');
  update public.events set version=version+1 where id=p_event;
end;
$$;

create function public.add_pending_members(p_event uuid,p_version bigint,p_names text[])
returns void language sql security invoker set search_path = '' as $$
  select private.add_pending_members(p_event,p_version,p_names);
$$;
create function public.invite_options(p_code uuid)
returns table(title text, joined_id uuid, closed boolean, full_event boolean, paused boolean, choices jsonb)
language sql stable security invoker set search_path = '' as $$
  select * from private.invite_options(p_code);
$$;
create function public.claim_member(p_code uuid,p_key uuid)
returns uuid language sql security invoker set search_path = '' as $$
  select private.claim_member(p_code,p_key);
$$;
create function public.release_member(p_event uuid,p_version bigint,p_member uuid)
returns void language sql security invoker set search_path = '' as $$
  select private.release_member(p_event,p_version,p_member);
$$;

revoke execute on function private.lock_organizer(uuid,bigint),
  private.add_pending_members(uuid,bigint,text[]), public.add_pending_members(uuid,bigint,text[]),
  private.invite_options(uuid), public.invite_options(uuid),
  private.claim_member(uuid,uuid), public.claim_member(uuid,uuid),
  private.release_member(uuid,bigint,uuid), public.release_member(uuid,bigint,uuid)
  from public,anon,authenticated;
grant execute on function
  private.add_pending_members(uuid,bigint,text[]), public.add_pending_members(uuid,bigint,text[]),
  private.invite_options(uuid), public.invite_options(uuid),
  private.claim_member(uuid,uuid), public.claim_member(uuid,uuid),
  private.release_member(uuid,bigint,uuid), public.release_member(uuid,bigint,uuid)
  to authenticated;
