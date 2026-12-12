import { expect, test } from "vitest";
import { joinSample, sampleEvent, saveSampleBill } from "./sample-event";
import { settleBills } from "./supabase/event-snapshot";

function amounts(event: ReturnType<typeof sampleEvent>) {
  const { net } = settleBills(
    event.members,
    event.rounds.flatMap((r) => r.expenses),
  );
  return event.members.map((m) => net[m.id] ?? 0);
}

test("途中参加でも一次会と登録済みの二次会の負担額は変わらない", () => {
  const initial = sampleEvent();
  const next = joinSample(initial);
  expect(amounts(initial)).toEqual([5500, -1500, -4000]);
  expect(amounts(next)).toEqual([5500, -1500, -4000, 0]);
  expect(next.rounds[0]).toEqual(initial.rounds[0]);
  expect(next.rounds[1].round_members.map((m) => m.member_id)).toEqual([
    initial.members[0].id,
    initial.members[1].id,
    next.members[3].id,
  ]);
});

test("途中参加者が立て替えた会計を編集しても二重計上しない", () => {
  const next = joinSample(sampleEvent());
  const round = next.rounds[1];
  const bill = (total: number) => ({
    id: "late-bill",
    title: "夜食",
    total_yen: total,
    round_id: round.id,
    rounding_mode: "nearest" as const,
    rounding_unit: 1 as const,
    remainder_member_id: null,
    entries: round.round_members.map(({ member_id }) => ({
      member_id,
      weight: 1,
      fixed_yen: 0,
      paid: member_id === next.members[3].id ? total : 0,
      yen: total / 3,
    })),
  });
  const saved = saveSampleBill(next, bill(6000));
  const edited = saveSampleBill(saved, bill(3000));
  expect(amounts(saved)).toEqual([3500, -3500, -4000, 4000]);
  expect(amounts(edited)).toEqual([4500, -2500, -4000, 2000]);
  expect(edited.rounds[1].expenses).toHaveLength(2);
  expect(amounts(sampleEvent())).toEqual([5500, -1500, -4000]);
});

test("終了後や定員に達したときは参加できない", () => {
  let event = sampleEvent();
  const closed = { ...event, closed_at: "2026-01-02T00:00:00Z" };
  expect(joinSample(closed)).toBe(closed);
  for (let i = 0; i < 17; i++) event = joinSample(event);
  expect(event.members).toHaveLength(20);
  expect(joinSample(event)).toBe(event);
});
