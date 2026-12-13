import { expect, test, vi } from "vitest";
import { createTransferPlanner } from "./shared-plan";
import { planTransfers } from "./transfers";

function balances(prefix: string, amount = 100) {
  return new Map(
    Array.from(
      { length: 14 },
      (_, i) => [prefix + (i + 1), i === 0 ? 13 * amount : -amount] as const,
    ),
  );
}

test("同じ残高で繰り返し探索せず、閲覧中の参加者IDにだけ送金先を対応させる", () => {
  const solve = vi.fn(planTransfers);
  const plan = createTransferPlanner(solve);
  const team = balances("first-");
  const another = balances("second-");
  const first = plan(team);
  expect(first).toEqual(planTransfers(team));
  first.transfers[0] = { from: "changed", to: "changed", yen: 33 };
  expect(plan(new Map([...another].reverse()))).toEqual(planTransfers(another));
  expect(solve).toHaveBeenCalledTimes(1);
  expect(
    [...solve.mock.calls[0][0].keys()].every((key) => /^\d\d$/.test(key)),
  ).toBe(true);
  expect(plan(balances("third-", 101))).toEqual(
    planTransfers(balances("third-", 101)),
  );
  expect(solve).toHaveBeenCalledTimes(2);
});

test("近似結果を固定せず、同額のときも再探索する", () => {
  const solve = vi.fn((net: ReadonlyMap<string, number>) => ({
    ...planTransfers(net),
    optimal: false,
  }));
  const plan = createTransferPlanner(solve);
  for (let i = 0; i < 2; i++) expect(plan(balances("p")).optimal).toBe(false);
  expect(solve).toHaveBeenCalledTimes(2);
});
