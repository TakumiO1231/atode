import type { Allocation } from "./calculation/allocation";
import type { Bill, EventDetails, Round } from "./events";

export function parseAmount(text: string) {
  const s = text.normalize("NFKC").trim();
  if (!s) return 0;
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s)) return NaN;
  return Number(s.replaceAll(",", ""));
}

export function isIncluded(part: Bill["allocations"][number]) {
  return !!(part.weight || part.fixed_yen || part.yen);
}

// 明細のない途中参加者と、金額・比率とも0で明示的に外した人を区別する。
export function defaultShares(round: Round) {
  const last = round.expenses.at(-1);
  return round.people
    .filter((m) => {
      if (m.left_at) return false;
      const part = last?.allocations.find((a) => a.member_id === m.id);
      return !part || isIncluded(part);
    })
    .map((m) => m.id);
}

export function orderedBills(event: EventDetails) {
  return event.rounds
    .flatMap((round) => round.expenses.map((bill) => ({ round, bill })))
    .sort((a, b) => b.bill.slot - a.bill.slot);
}

export function memberLabel(
  person: EventDetails["allMembers"][number],
  me: string,
) {
  if (person.id === me) return "自分";
  return person.label === "自分" ? "自分（" + person.seat + "）" : person.label;
}

export function summaryOfBill(bill: Bill, round: Round, me: string) {
  const payers = bill.payments.map((p) => {
    const person = round.people.find((m) => m.id === p.member_id);
    return person ? memberLabel(person, me) : "参加者";
  });
  const title =
    bill.title.startsWith(round.name + " ") &&
    /^\d+件目$/.test(bill.title.slice(round.name.length + 1))
      ? ""
      : bill.title;
  return {
    payers: payers.join("・"),
    count: bill.allocations.filter(isIncluded).length,
    title,
  };
}

// 今の会にいない人が再合流したら、新しい会と会計を一括登録する。
function needsNewRound(round: Round, entries: Allocation[]) {
  const present = new Set(round.people.map((p) => p.id));
  return entries.some(
    (line) =>
      (line.paid || line.weight || line.fixed_yen) &&
      !present.has(line.member_id),
  );
}

// 除外した人の0円の明細は次回の初期選択に使う。会に属さない人は保存対象から外す。
export function billDestination(
  round: Round,
  entries: Allocation[],
  creating: boolean,
) {
  const newRound = creating || needsNewRound(round, entries);
  const active = new Set(round.people.map((p) => p.id));
  const rows = entries.filter((line) =>
    creating
      ? line.paid || line.weight || line.fixed_yen
      : newRound || active.has(line.member_id),
  );
  return { newRound, rows };
}
