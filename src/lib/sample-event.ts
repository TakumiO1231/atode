import type { DraftBill } from "./events";
import type { EventSnapshot } from "./supabase/event-snapshot";

type Sample = Omit<EventSnapshot, "settlement" | "me">;
type Round = Sample["rounds"][number];
type Expense = Round["expenses"][number];

function sampleMember(seat: number) {
  const names = [
    "あおい",
    "れん",
    "ゆう",
    "ひなた",
    "みお",
    "そら",
    "りく",
    "さき",
  ];
  return {
    id: "person-" + seat,
    seat,
    display_name: names[seat - 1] ?? "メンバー" + seat,
    group_id: null,
    left_at: null,
    registration: "direct",
  };
}

function exampleRound(
  position: number,
  name: string,
  people: Sample["members"],
  payer: string,
  title: string,
  total: number,
): Round {
  return {
    id: "round-" + position,
    name,
    position,
    round_members: people.map((p) => ({ member_id: p.id })),
    expenses: [
      {
        id: "bill-" + position,
        slot: position,
        title,
        total_yen: total,
        rounding_mode: "nearest",
        rounding_unit: 1,
        remainder_member_id: null,
        payments: [{ member_id: payer, yen: total }],
        allocations: people.map((p) => ({
          member_id: p.id,
          weight: 1,
          fixed_yen: 0,
          yen: total / people.length,
        })),
      },
    ],
  };
}

export function sampleEvent(): Sample {
  const members = [1, 2, 3].map(sampleMember);
  return {
    id: "sample",
    title: "友だちと忘年会",
    closed_at: null,
    created_at: "2026-01-01T00:00:00Z",
    invite_code: "",
    invite_paused: false,
    creator: [{ actor_member_id: members[0].id }],
    version: 1,
    members,
    groups: [],
    rounds: [
      exampleRound(1, "一次会", members, members[0].id, "居酒屋", 12000),
      exampleRound(
        2,
        "二次会",
        members.slice(0, 2),
        members[1].id,
        "カラオケ",
        5000,
      ),
    ],
  };
}

// お試しのホーム。一次会後に4人でタクシー代も立て替えた状態。
export function demoEvent(): Sample {
  const members = [1, 2, 3, 4].map(sampleMember);
  members[3].display_name = "りく";
  const dinner = exampleRound(
    1,
    "一次会",
    members,
    members[0].id,
    "居酒屋",
    12000,
  );
  const taxi = exampleRound(
    2,
    "一次会",
    members,
    members[1].id,
    "タクシー",
    2000,
  );
  return {
    ...sampleEvent(),
    title: "大学の忘年会",
    members,
    rounds: [{ ...dinner, expenses: [...dinner.expenses, ...taxi.expenses] }],
  };
}

// 途中参加は最新の会の対象者だけに追加し、確定済みの会計はそのままにする。
export function joinSample(event: Sample, nickname?: string): Sample {
  if (event.closed_at || event.members.length >= 20) return event;
  const person = sampleMember(event.members.length + 1);
  if (nickname?.trim()) person.display_name = nickname.trim();
  else if (event.members.some((m) => m.display_name === person.display_name))
    person.display_name = "メンバー" + person.seat;
  return {
    ...event,
    version: event.version + 1,
    members: [...event.members, person],
    rounds: event.rounds.map((r, i) =>
      i === event.rounds.length - 1
        ? {
            ...r,
            round_members: [...r.round_members, { member_id: person.id }],
          }
        : r,
    ),
  };
}

export function addSampleRound(
  event: Sample,
  name: string,
  ids: string[],
  bill?: Omit<DraftBill, "round_id">,
): Sample {
  const position = event.rounds.length + 1;
  const round = {
    id: "round-" + position,
    position,
    name,
    round_members: ids.map((member_id) => ({ member_id })),
    expenses: [],
  };
  const updated = {
    ...event,
    version: event.version + 1,
    rounds: [...event.rounds, round],
  };
  return bill
    ? saveSampleBill(updated, { ...bill, round_id: round.id })
    : updated;
}

export function saveSampleBill(event: Sample, draft: DraftBill): Sample {
  const { entries, round_id, ...fields } = draft;
  const bills = event.rounds.flatMap((r) => r.expenses);
  const old = bills.find((b) => b.id === draft.id);
  const expense: Expense = {
    ...fields,
    slot: old?.slot ?? bills.length + 1,
    payments: entries
      .filter((p) => p.paid > 0)
      .map((p) => ({ member_id: p.member_id, yen: p.paid })),
    allocations: entries.map(({ member_id, weight, fixed_yen, yen }) => ({
      member_id,
      weight,
      fixed_yen,
      yen,
    })),
  };
  return {
    ...event,
    version: event.version + 1,
    rounds: event.rounds.map((r) => {
      if (r.id !== round_id) return r;
      const expenses = old
        ? r.expenses.map((b) => (b.id === expense.id ? expense : b))
        : [...r.expenses, expense];
      return { ...r, expenses };
    }),
  };
}

export function sampleGroups(
  event: Sample,
  names: Record<string, string>,
): Sample {
  const groups = [...new Set(Object.values(names).filter(Boolean))].map(
    (name, i) => ({ id: "group-" + i, name }),
  );
  return {
    ...event,
    version: event.version + 1,
    groups,
    members: event.members.map((m) => ({
      ...m,
      group_id: groups.find((g) => g.name === names[m.id])?.id ?? null,
    })),
  };
}
