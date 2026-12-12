-- 既存の参加者と新しいブラウザの紐付けだけを移す。本人確認には招待と個人別コードが両方必要。
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- 公開スキーマの参加者一覧、変更履歴、Realtime には照合用の値も含めない。
create table private.member_recovery (
  event_id uuid not null,
  member_id uuid not null,
  code_hash bytea not null check (octet_length(code_hash)=32),
  generation integer not null check (generation>0),
  primary key (event_id, member_id),
  foreign key (event_id, member_id) references public.members(event_id, id),
  unique (event_id, code_hash)
);
create table private.recovery_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  attempts smallint not null check (attempts between 1 and 5)
);
alter table private.member_recovery enable row level security;
alter table private.recovery_limits enable row level security;
revoke all on private.member_recovery, private.recovery_limits from public, anon, authenticated;

-- 退会した参加者の古いコードは、同じ席で再参加しても有効にしない。
create function private.revoke_departed_recovery() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.member_recovery where event_id=new.event_id and member_id=new.id;
  return new;
end;
$$;
create trigger revoke_departed_recovery after update of left_at on public.members
  for each row when (new.left_at is not null) execute function private.revoke_departed_recovery();

-- 発行済みかどうかと、他のタブで再発行されていないかを本人だけが確認できる。
create function private.my_recovery_generation(p_event uuid) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := private.my_member_id(p_event);
begin
  if actor is null then raise exception 'not_a_member' using errcode='42501'; end if;
  return coalesce((select generation from private.member_recovery
                    where event_id=p_event and member_id=actor),0);
end;
$$;

-- 親イベントをロックした発行・復旧処理からのみ呼び出す。
-- 32種類の文字から一様に30文字を選ぶ。元の文字列は発行時の応答にだけ使う。
create function private.rotate_recovery(p_event uuid, p_member uuid) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  random_bytes bytea := extensions.gen_random_bytes(30);
  secret text := '';
begin
  for i in 0..29 loop
    secret := secret || substr(alphabet, 1 + (get_byte(random_bytes,i) % 32), 1);
  end loop;
  insert into private.member_recovery as saved (event_id,member_id,code_hash,generation)
    values(p_event,p_member,sha256(convert_to(p_event::text||':'||secret,'UTF8')),1)
    on conflict (event_id, member_id) do update set
      code_hash=excluded.code_hash, generation=saved.generation+1;
  return secret;
end;
$$;

create function private.issue_recovery_code(p_event uuid, p_generation integer) returns text
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.my_member_id(p_event);
begin
  if actor is null then raise exception 'not_a_member' using errcode='42501'; end if;
  perform 1 from public.events where id=p_event for update;
  if private.my_member_id(p_event) is distinct from actor then
    raise exception 'not_a_member' using errcode='42501';
  end if;
  if private.my_recovery_generation(p_event) is distinct from p_generation then
    raise exception 'code_changed';
  end if;
  return private.rotate_recovery(p_event,actor);
end;
$$;

-- 誤入力でも試行回数を確定するため、失敗時は例外ではなく空の結果を返す。
-- すでに参加済みの端末を別の人に切り替えたり、退出者を復帰させたりしない。
create function private.recover_member(p_invite uuid,p_secret text)
returns table(event_id uuid, replacement_code text, limited boolean)
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  target uuid;
  participant uuid;
  wanted bytea;
  started timestamptz := clock_timestamp();
begin
  if caller is null then raise exception 'authentication_required' using errcode='42501'; end if;
  insert into private.recovery_limits as quota(user_id,window_start,attempts)
    values(caller,started,1) on conflict (user_id) do update set
      attempts=case when quota.window_start <= started - interval '1 minute'
        then 1 else quota.attempts+1 end,
      window_start=case when quota.window_start <= started - interval '1 minute'
        then started else quota.window_start end
    where quota.attempts<5 or quota.window_start <= started - interval '1 minute';
  limited := not found;
  if limited or p_secret is null or octet_length(p_secret)<>30 or
     p_secret collate "C" !~ '^[A-HJ-NP-Z2-9]{30}$' then
    return next; return;
  end if;
  select e.id into target from public.events e where e.invite_code=p_invite;
  if target is null then return next; return; end if;
  wanted := sha256(convert_to(target::text||':'||p_secret,'UTF8'));
  -- 誤入力時はイベントの編集を待たせない。照合後にロックし、最新のコードを再確認する。
  if not exists (select from private.member_recovery r where r.event_id=target and r.code_hash=wanted) then
    return next; return;
  end if;
  perform 1 from public.events e where e.id=target and e.invite_code=p_invite for update;
  if not found or exists (select from public.members m where m.event_id=target and m.user_id=caller) then
    return next; return;
  end if;
  select m.id into participant from private.member_recovery r
    join public.members m on m.event_id=r.event_id and m.id=r.member_id
    where r.event_id=target and r.code_hash=wanted and m.left_at is null
    for update of m,r;
  if participant is null then return next; return; end if;

  update public.members m set user_id=caller where m.event_id=target and m.id=participant;
  replacement_code := private.rotate_recovery(target,participant);
  insert into public.audit_logs(event_id,actor_member_id,action,summary)
    values(target,participant,'member_recovered','別のブラウザで参加情報を復旧しました');
  update public.events e set version=e.version+1 where e.id=target;
  event_id := target;
  return next;
end;
$$;

-- 復旧と書き込みが重なった場合にも、ロック取得後の参加者本人だけが保存できる。
create or replace function private.lock_event(p_event uuid, p_version bigint)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := private.my_member_id(p_event);
  target public.events%rowtype;
begin
  if actor is null then raise exception 'not_a_member' using errcode='42501'; end if;
  select * into strict target from public.events where id = p_event for update;
  if private.my_member_id(p_event) is distinct from actor then
    raise exception 'not_a_member' using errcode='42501';
  end if;
  if target.closed_at is not null then raise exception 'event_closed'; end if;
  if target.version is distinct from p_version then raise exception 'event_changed'; end if;
  return actor;
end;
$$;

create function public.my_recovery_generation(p_event uuid) returns integer
language sql stable security invoker set search_path = '' as $$
  select private.my_recovery_generation(p_event);
$$;
create function public.issue_recovery_code(p_event uuid,p_generation integer) returns text
language sql security invoker set search_path = '' as $$
  select private.issue_recovery_code(p_event,p_generation);
$$;
create function public.recover_member(p_invite uuid,p_secret text)
returns table(event_id uuid,replacement_code text,limited boolean)
language sql security invoker set search_path = '' as $$
  select * from private.recover_member(p_invite,p_secret);
$$;

revoke execute on function
  private.revoke_departed_recovery(), private.rotate_recovery(uuid,uuid),
  private.my_recovery_generation(uuid), private.issue_recovery_code(uuid,integer),
  private.recover_member(uuid,text), public.my_recovery_generation(uuid),
  public.issue_recovery_code(uuid,integer), public.recover_member(uuid,text)
  from public,anon,authenticated;
grant execute on function
  private.my_recovery_generation(uuid), private.issue_recovery_code(uuid,integer),
  private.recover_member(uuid,text), public.my_recovery_generation(uuid),
  public.issue_recovery_code(uuid,integer), public.recover_member(uuid,text)
  to authenticated;
