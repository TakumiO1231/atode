import { expect, test } from "vitest";
import { allocate } from "./calculation/allocation";
import { eventDetails, type EventDetails } from "./events";
import {
  billDestination,
  defaultShares,
  orderedBills,
  parseAmount,
  summaryOfBill,
} from "./bill-input";
import {
  addSampleRound,
  demoEvent,
  joinSample,
  sampleEvent,
  saveSampleBill,
} from "./sample-event";
import { settleBills } from "./supabase/event-snapshot";

type Sample = ReturnType<typeof demoEvent>;

function details(data: Sample, index = 1) {
  return eventDetails({
    ...data,
    me: data.members[index].id,
    settlement: settleBills(
      data.members,
      data.rounds.flatMap((r) => r.expenses),
    ),
  });
}

function split(event: EventDetails, ids: string[], total = 6000) {
  const result = allocate(
    total,
    event.members.map((m) => ({
      member_id: m.id,
      paid: m.id === event.me ? total : 0,
      weight: ids.includes(m.id) ? 1 : 0,
      fixed_yen: 0,
    })),
    1,
    "nearest",
    null,
  );
  expect(result.error).toBe("");
  return result.entries;
}

function payForThree() {
  const data = demoEvent(),
    event = details(data);
  const round = event.rounds[0];
  const ids = defaultShares(round).slice(0, 3);
  const dest = billDestination(round, split(event, ids), false);
  expect(dest.newRound).toBe(false);
  expect(dest.rows.map((m) => m.yen)).toEqual([2000, 2000, 2000, 0]);
  return saveSampleBill(data, {
    round_id: round.id,
    id: "extra",
    title: "一次会 3件目",
    total_yen: 6000,
    rounding_unit: 1,
    rounding_mode: "nearest",
    remainder_member_id: null,
    entries: dest.rows,
  });
}

test("カンマと全角数字を受け付け、小数や誤った桁区切りを拒否する", () => {
  expect(parseAmount("6,000")).toBe(6000);
  expect(parseAmount(" ６，０００ ")).toBe(6000);
  expect(parseAmount("12000")).toBe(12000);
  expect(parseAmount("2,147,483,647")).toBe(2147483647);
  for (const n of ["6.00", "6,00", "-100", "1e3", "6円"])
    expect(parseAmount(n)).toBeNaN();
});

test("デモの4人からりくを外し、1,500円の支払いから2,500円の受け取りになる", () => {
  const start = details(demoEvent());
  expect(start.settlement.net[start.me]).toBe(-1500);
  const event = details(payForThree());
  expect(event.settlement.net[event.me]).toBe(2500);
  const rows = orderedBills(event);
  expect(rows.map((row) => row.bill.total_yen)).toEqual([6000, 2000, 12000]);
  expect(summaryOfBill(rows[0].bill, rows[0].round, event.me)).toEqual({
    payers: "自分",
    count: 3,
    title: "",
  });
  expect(summaryOfBill(rows[1].bill, rows[1].round, event.me).title).toBe(
    "タクシー",
  );
  expect(defaultShares(rows[0].round)).toEqual(
    event.members.slice(0, 3).map((m) => m.id),
  );
});

test("参加前の負担はゼロ。前回外した人と後から入った同名の人を区別する", () => {
  const prior = payForThree();
  const event = details(joinSample(prior, "りく"), 4);
  expect(event.settlement.net[event.me] ?? 0).toBe(0);
  expect(event.members[3].label).toBe("りく（4）");
  expect(event.rounds[0].expenses).toEqual(prior.rounds[0].expenses);
  expect(defaultShares(event.rounds[0])).toEqual([
    ...prior.members.slice(0, 3).map((m) => m.id),
    event.me,
  ]);
  expect(
    defaultShares({
      ...event.rounds[0],
      people: event.members.map((person, i) =>
        i === 0 ? { ...person, left_at: "2026-01-02" } : person,
      ),
    }),
  ).not.toContain(event.members[0].id);
});

test("二次会にいない人の0円明細を送らず、再合流時は会と会計をまとめて追加する", () => {
  const data = sampleEvent(),
    event = details(data);
  const round = event.rounds[1];
  const ids = event.members.map((m) => m.id);
  const current = billDestination(round, split(event, ids.slice(0, 2)), false);
  expect(current.newRound).toBe(false);
  expect(current.rows.map((l) => l.member_id)).toEqual(ids.slice(0, 2));
  const rejoin = billDestination(round, split(event, ids), false);
  expect(rejoin.newRound).toBe(true);
  const after = addSampleRound(data, "三次会", ids, {
    id: "third",
    title: "三次会 1件目",
    total_yen: 6000,
    rounding_unit: 1,
    rounding_mode: "nearest",
    remainder_member_id: null,
    entries: rejoin.rows,
  });
  expect(after.rounds.slice(0, 2)).toEqual(data.rounds);
  expect(defaultShares(details(after).rounds[2])).toEqual(ids);
  const explicit = billDestination(round, split(event, [ids[1], ids[2]]), true);
  expect(explicit.rows.map((l) => l.member_id)).toEqual(ids.slice(1));
});
test("割り勘対象外の人が立て替えても支払いが失われない", () => {
  const event = details(sampleEvent(), 2);
  const ids = event.members.map((m) => m.id);
  const dest = billDestination(
    event.rounds[1],
    split(event, ids.slice(0, 2)),
    true,
  );
  expect(dest.newRound).toBe(true);
  expect(dest.rows.find((l) => l.member_id === event.me)).toMatchObject({
    paid: 6000,
    yen: 0,
  });
});
