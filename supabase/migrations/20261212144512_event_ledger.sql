-- 1回の会計に対し、立替と確定した負担を別々に記録する。
-- 子テーブルの外部キーには必ず event_id を含める。
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> ''),
  version bigint not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

create table public.groups (
  event_id uuid not null references public.events(id),
  id uuid not null default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  primary key (event_id, id)
);

create table public.members (
  event_id uuid not null references public.events(id),
  id uuid not null default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  display_name text not null check (btrim(display_name) <> ''),
  group_id uuid,
  seat smallint not null check (seat between 1 and 20),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (event_id, id),
  foreign key (event_id, group_id) references public.groups(event_id, id),
  unique (user_id, event_id)
);

-- 退出者を過去の会計に残し、空いた番号を再利用できるようにする。
create unique index active_member_seats on public.members(event_id, seat)
  where left_at is null;
create index members_by_group on public.members(event_id, group_id);

create table public.rounds (
  event_id uuid not null references public.events(id),
  id uuid not null default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  position integer not null check (position > 0),
  primary key (event_id, id),
  unique (event_id, position)
);

create table public.round_members (
  event_id uuid not null,
  round_id uuid not null,
  member_id uuid not null,
  primary key (event_id, round_id, member_id),
  foreign key (event_id, round_id) references public.rounds(event_id, id),
  foreign key (event_id, member_id) references public.members(event_id, id)
);
create index rounds_by_member on public.round_members(event_id, member_id);

create table public.expenses (
  event_id uuid not null,
  id uuid not null default gen_random_uuid(),
  round_id uuid not null,
  title text not null check (btrim(title) <> ''),
  slot smallint not null check (slot between 1 and 50),
  total_yen integer not null check (total_yen > 0),
  rounding_unit smallint not null default 1 check (rounding_unit in (1, 100, 500, 1000)),
  remainder_member_id uuid,
  created_at timestamptz not null default now(),
  primary key (event_id, id),
  unique (event_id, slot),
  unique (event_id, round_id, id),
  foreign key (event_id, round_id) references public.rounds(event_id, id),
  foreign key (event_id, round_id, remainder_member_id)
    references public.round_members(event_id, round_id, member_id)
);
create index expenses_by_recipient on public.expenses(event_id, round_id, remainder_member_id);

create table public.payments (
  event_id uuid not null,
  round_id uuid not null,
  expense_id uuid not null,
  member_id uuid not null,
  yen integer not null check (yen > 0),
  primary key (event_id, round_id, expense_id, member_id),
  foreign key (event_id, round_id, expense_id) references public.expenses(event_id, round_id, id),
  foreign key (event_id, round_id, member_id) references public.round_members(event_id, round_id, member_id)
);
create index payments_by_member on public.payments(event_id, round_id, member_id);

create table public.allocations (
  event_id uuid not null,
  round_id uuid not null,
  expense_id uuid not null,
  member_id uuid not null,
  yen integer not null check (yen >= 0),
  primary key (event_id, round_id, expense_id, member_id),
  foreign key (event_id, round_id, expense_id) references public.expenses(event_id, round_id, id),
  foreign key (event_id, round_id, member_id) references public.round_members(event_id, round_id, member_id)
);
create index allocations_by_member on public.allocations(event_id, round_id, member_id);

create table public.audit_logs (
  event_id uuid not null references public.events(id),
  id uuid not null default gen_random_uuid(),
  actor_member_id uuid,
  action text not null check (btrim(action) <> ''),
  summary text not null,
  created_at timestamptz not null default now(),
  primary key (event_id, id),
  foreign key (event_id, actor_member_id) references public.members(event_id, id)
);
create index audit_by_actor on public.audit_logs(event_id, actor_member_id);
create index audit_by_time on public.audit_logs(event_id, created_at desc);

-- 複数の立替・負担をすべて書き込んだ時点で会計単位の整合性を確認する。
create function private.check_expense_totals() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  item jsonb;
  bill public.expenses%rowtype;
  paid bigint;
  allocated bigint;
  largest integer;
  recipient_paid integer;
begin
  if tg_op = 'DELETE' then
    item := to_jsonb(old);
  else
    item := to_jsonb(new);
  end if;

  if tg_op = 'UPDATE' and
    (old.event_id <> new.event_id or old.round_id <> new.round_id or
     coalesce(to_jsonb(old)->>'expense_id', to_jsonb(old)->>'id') <>
     coalesce(item->>'expense_id', item->>'id')) then
    raise exception '会計の所属は変更できません' using errcode = '23514';
  end if;

  select * into bill from public.expenses
    where event_id = (item->>'event_id')::uuid
      and id = coalesce(item->>'expense_id', item->>'id')::uuid
    for update;
  if not found then
    return null;
  end if;

  select sum(yen), max(yen), max(yen) filter (where member_id = bill.remainder_member_id)
    into paid, largest, recipient_paid from public.payments
    where event_id = bill.event_id and round_id = bill.round_id and expense_id = bill.id;
  select sum(yen) into allocated from public.allocations
    where event_id = bill.event_id and round_id = bill.round_id and expense_id = bill.id;
  if paid is distinct from bill.total_yen or allocated is distinct from bill.total_yen then
    raise exception '会計額、立替合計、負担合計が一致しません' using errcode = '23514';
  end if;
  if bill.remainder_member_id is not null and recipient_paid is distinct from largest then
    raise exception '端数の負担者は最大立替者から選択してください' using errcode = '23514';
  end if;
  return null;
end;
$$;

revoke execute on function private.check_expense_totals() from public, anon, authenticated;

create constraint trigger check_bill after insert or update on public.expenses
  deferrable initially deferred for each row execute function private.check_expense_totals();
create constraint trigger check_payments after insert or update or delete on public.payments
  deferrable initially deferred for each row execute function private.check_expense_totals();
create constraint trigger check_allocations after insert or update or delete on public.allocations
  deferrable initially deferred for each row execute function private.check_expense_totals();

-- members 自身の RLS を再帰評価しないため、本人が参加中の ID だけを非公開スキーマで取得する。
create function private.my_event_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select event_id from public.members
    where user_id = (select auth.uid()) and left_at is null;
$$;
revoke execute on function private.my_event_ids() from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.my_event_ids() to authenticated;

-- 会計の書き込みはサーバーで検証後に一括で行う。ブラウザには参加中のデータの読取だけを許可する。
do $$
declare
  relation_name text;
  event_column text;
begin
  foreach relation_name in array array[
    'events', 'groups', 'members', 'rounds', 'round_members',
    'expenses', 'payments', 'allocations', 'audit_logs'
  ] loop
    event_column := case when relation_name = 'events' then 'id' else 'event_id' end;
    execute format('alter table public.%I enable row level security', relation_name);
    execute format('revoke all on public.%I from public, anon, authenticated', relation_name);
    execute format(
      'create policy participant_read on public.%I for select to authenticated
       using (%I in (select private.my_event_ids()))', relation_name, event_column
    );
    if relation_name <> 'members' then
      execute format('grant select on public.%I to authenticated', relation_name);
    end if;
  end loop;
end;
$$;
grant select (event_id, id, display_name, group_id, seat, joined_at, left_at)
  on public.members to authenticated;

-- クライアントはイベントの版が変わったら会計一覧を読み直す。
alter publication supabase_realtime add table public.events;
