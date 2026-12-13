import type { Allocation } from "./calculation/allocation";
import type { Bill, EventDetails, Round } from "./events";

// 人の追加・名前の引き継ぎ・解除は1人につき1版。会計やグループの更新が混ざったら再確認する。
export function onlyMembersJoined(before: EventDetails, after: EventDetails) {
  const added = after.members.length - before.members.length;
  const registrations = new Map(
    before.members.map((m) => [m.id, m.registration]),
  );
  const changes = after.members.filter((member) => {
    const old = registrations.get(member.id);
    return old
      ? old !== member.registration
      : member.registration === "claimed";
  }).length;
  if (
    added < 0 ||
    added + changes === 0 ||
    after.version - before.version !== added + changes ||
    before.id !== after.id ||
    before.me !== after.me ||
    before.closed_at ||
    after.closed_at ||
    before.rounds.length !== after.rounds.length
  )
    return false;
  const active = new Set(after.members.map((m) => m.id));
  return (
    before.members.every((m) => active.has(m.id)) &&
    before.rounds.every((r, i) => r.id === after.rounds[i].id)
  );
}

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
  joinedDuringInput: ReadonlySet<string> = new Set(),
) {
  const newRound = creating || needsNewRound(round, entries);
  const active = new Set(round.people.map((p) => p.id));
  const rows = entries.filter((line) => {
    // 入力中に合流した人は本人を選んだ場合だけ今回の明細に含める。
    // 未選択のまま0円の行を残すと、次の会計からも外れてしまう。
    if (creating || joinedDuringInput.has(line.member_id))
      return line.paid || line.weight || line.fixed_yen;
    return newRound || active.has(line.member_id);
  });
  return { newRound, rows };
}
