-- 会計閲覧用の URL と参加権を渡す URL を分ける。招待コードは参加者だけが読める。
alter table public.events add column invite_code uuid not null default gen_random_uuid() unique;

-- ブラウザからの直接書き込みは許可せず、一度の呼び出しで関連する行を確定する。
create function private.create_event(p_id uuid, p_title text, p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  creator uuid;
  first_round uuid;
  title_input text := btrim(p_title, E' \t\r\n　');
  name_input text := btrim(p_name, E' \t\r\n　');
begin
  if caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  if p_id is null or coalesce(length(title_input), 0) not between 1 and 60
    or coalesce(length(name_input), 0) not between 1 and 24
    or title_input ~ '[[:cntrl:]]' or name_input ~ '[[:cntrl:]]' then
    raise exception 'invalid_event_input' using errcode = '22023';
  end if;

  insert into public.events(id, title) values (p_id, title_input)
    on conflict (id) do nothing;
  if not found then
    -- 通信が途切れた場合に同じ作成リクエストを再送できるようにする。
    if exists (
      select 1 from public.members m join public.events e on e.id = m.event_id
      where e.id = p_id and m.user_id = caller and m.left_at is null
        and m.seat = 1 and m.display_name = name_input and e.title = title_input
    ) then
      return p_id;
    end if;
    raise exception 'event_conflict' using errcode = '23505';
  end if;

  insert into public.members(event_id, user_id, display_name, seat)
    values (p_id, caller, name_input, 1) returning id into creator;
  insert into public.rounds(event_id, name, position)
    values (p_id, '一次会', 1) returning id into first_round;
  insert into public.round_members(event_id, round_id, member_id)
    values (p_id, first_round, creator);
  insert into public.audit_logs(event_id, actor_member_id, action, summary)
    values (p_id, creator, 'event_created', 'イベントを作成しました');
  return p_id;
end;
$$;

-- 招待の確認では会計・参加者名を返さない。既存の参加者には移動先を返す。
create function private.invite_info(p_code uuid)
returns table(title text, joined_id uuid, closed boolean, full_event boolean)
language sql stable security definer set search_path = '' as $$
  select e.title,
    case when exists (select 1 from public.members m
        where m.event_id = e.id and m.user_id = auth.uid() and m.left_at is null)
      then e.id end,
    e.closed_at is not null,
    (select count(*) >= 20 from public.members m where m.event_id = e.id and m.left_at is null)
  from public.events e where auth.uid() is not null and e.invite_code = p_code;
$$;

create function private.join_event(p_code uuid, p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  target public.events%rowtype;
  participant uuid;
  current_round uuid;
  free_seat smallint;
  name_input text := btrim(p_name, E' \t\r\n　');
begin
  if caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  if coalesce(length(name_input), 0) not between 1 and 24 or name_input ~ '[[:cntrl:]]' then
    raise exception 'invalid_member_name' using errcode = '22023';
  end if;

  -- 同時参加と終了処理をイベントごとに直列化する。
  select * into target from public.events where invite_code = p_code for update;
  if not found then
    raise exception 'invalid_invite';
  end if;
  if exists (select 1 from public.members
    where event_id = target.id and user_id = caller and left_at is null) then
    return target.id;
  end if;
  if target.closed_at is not null then
    raise exception 'event_closed';
  end if;

  select n into free_seat from generate_series(1,20) as n
    where not exists (select 1 from public.members
      where event_id = target.id and seat = n and left_at is null)
    order by n limit 1;
  if free_seat is null then
    raise exception 'event_full';
  end if;

  insert into public.members(event_id, user_id, display_name, seat)
    values (target.id, caller, name_input, free_seat)
    on conflict (user_id, event_id) do update
      set seat = excluded.seat, left_at = null, joined_at = now(),
          display_name = excluded.display_name, group_id = null
    returning id into participant;

  -- 途中参加は最新の次会だけに反映し、登録済みの負担額は変更しない。
  select id into strict current_round from public.rounds
    where event_id = target.id order by position desc limit 1;
  insert into public.round_members(event_id, round_id, member_id)
    values (target.id, current_round, participant) on conflict do nothing;
  insert into public.audit_logs(event_id, actor_member_id, action, summary)
    values (target.id, participant, 'member_joined', 'イベントに参加しました');
  update public.events set version = version + 1 where id = target.id;
  return target.id;
end;
$$;

create function public.create_event(p_id uuid, p_title text, p_name text)
returns uuid language sql security invoker set search_path = '' as $$
  select private.create_event(p_id, p_title, p_name);
$$;
create function public.invite_info(p_code uuid)
returns table(title text, joined_id uuid, closed boolean, full_event boolean)
language sql stable security invoker set search_path = '' as $$
  select * from private.invite_info(p_code);
$$;
create function public.join_event(p_code uuid, p_name text)
returns uuid language sql security invoker set search_path = '' as $$
  select private.join_event(p_code, p_name);
$$;

revoke execute on function
  private.create_event(uuid, text, text), private.invite_info(uuid), private.join_event(uuid, text),
  public.create_event(uuid, text, text), public.invite_info(uuid), public.join_event(uuid, text)
  from public, anon, authenticated;
grant execute on function
  private.create_event(uuid, text, text), private.invite_info(uuid), private.join_event(uuid, text),
  public.create_event(uuid, text, text), public.invite_info(uuid), public.join_event(uuid, text)
  to authenticated;
