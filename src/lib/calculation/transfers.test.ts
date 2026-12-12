import { expect, test } from "vitest";
import { balances } from "./balance";
import { planTransfers, type TransferPlan } from "./transfers";

const people = (values: number[]) =>
  new Map(values.map((v, i) => [String.fromCharCode(65 + i), v]));

function check(net: ReadonlyMap<string, number>, plan: TransferPlan) {
  const residual = new Map(net);
  for (const t of plan.transfers) {
    expect(t.from).not.toBe(t.to);
    expect(Number.isSafeInteger(t.yen)).toBe(true);
    expect(t.yen).toBeGreaterThan(0);
    expect(net.get(t.from)).toBeLessThan(0);
    expect(net.get(t.to)).toBeGreaterThan(0);
    residual.set(t.from, residual.get(t.from)! + t.yen);
    residual.set(t.to, residual.get(t.to)! - t.yen);
  }
  expect([...residual.values()].every((value) => value === 0)).toBe(true);
}
test("空の会計と全員相殺済みなら送金不要", () => {
  for (const values of [[], [0], [0, 0, 0]])
    expect(planTransfers(people(values))).toEqual({
      transfers: [],
      optimal: true,
    });
});
test("一次会と二次会を合算し、立替者同士でも差額だけを送る", () => {
  const e = (memberId: string, yen: number) => ({ memberId, yen });
  const net = balances([
    {
      payments: [e("A", 12000)],
      allocations: [e("A", 4000), e("B", 4000), e("C", 4000)],
    },
    { payments: [e("B", 5000)], allocations: [e("A", 2500), e("B", 2500)] },
  ]);
  expect(planTransfers(net)).toEqual({
    optimal: true,
    transfers: [
      { from: "C", to: "A", yen: 4000 },
      { from: "B", to: "A", yen: 1500 },
    ],
  });
});

test("先に大きい額から送ると4回、最少なら3回", () => {
  const net = people([-400, -500, -600, 900, 600, 0]);
  let now = 0;
  const early = planTransfers(net, () => (now += 500));
  expect(early.optimal).toBe(false);
  expect(early.transfers).toHaveLength(4);
  check(net, early);
  const exact = planTransfers(net);
  expect(exact.optimal).toBe(true);
  expect(exact.transfers).toHaveLength(3);
  check(net, exact);
});
test("探索が途中で終了しても、見つかった改善案を使う", () => {
  const net = people([
    -607, 133, -133, 180, -751, 82, -173, 76, -255, 550, -401, 700, -251, 850,
  ]);
  const run = (calls: number) =>
    planTransfers(net, () => (calls-- > 0 ? 0 : 500));
  const first = run(1),
    improved = run(2),
    exact = run(Infinity);
  expect(
    [first, improved, exact].map((p) => [p.optimal, p.transfers.length]),
  ).toEqual([
    [false, 13],
    [false, 12],
    [true, 11],
  ]);
  for (const p of [first, improved, exact]) check(net, p);
});
test("同じ金額が複数あっても、データの取得順で送金先が変わらない", () => {
  for (const values of [
    [-9, -8, -5, -4, -3, 12, 9, 8],
    [-5, -5, 5, 5],
    [0, -50, 50],
    [-4, -4, -4, 6, 6],
  ]) {
    const net = people(values);
    const expected = planTransfers(net);
    expect(planTransfers(new Map([...net].reverse()))).toEqual(expected);
    check(net, expected);
  }
});
test("1円単位の大きな残高と複数の受取人", () => {
  const max = 50 * 2147483647;
  const net = people([-max, 1, max - 1, 0]);
  const plan = planTransfers(net);
  expect(plan.optimal).toBe(true);
  expect(plan.transfers).toHaveLength(2);
  check(net, plan);
});
test("残高の合計不一致・不正な金額・空のIDを拒否", () => {
  for (const values of [
    [1, -2],
    [-1],
    [0.5, -0.5],
    [Infinity, -Infinity],
    [NaN],
    [2 ** 53, -(2 ** 53)],
    [Number.MAX_SAFE_INTEGER, 1, -Number.MAX_SAFE_INTEGER, -1],
  ]) {
    expect(() => planTransfers(people(values))).toThrow();
  }
  expect(() => planTransfers(new Map([[" ", 0]]))).toThrow();
});
test("20人でも全員の残高を消し込み、可能な最少回数を証明できる", () => {
  // 1円ずつ受け取る9人と、100円ずつ払う10人。最後の受取人を含まないゼロ和の組は存在しない。
  const net = people([...Array(10).fill(-100), ...Array(9).fill(1), 991]);
  const plan = planTransfers(net, () => 0);
  expect(plan.optimal).toBe(true);
  expect(plan.transfers).toHaveLength(19);
  check(net, plan);
});
test("退出者を含めて上限を超えても対象者を切り捨てない", () => {
  const net = people([...Array(11).fill(-100), ...Array(9).fill(1), 1091]);
  const plan = planTransfers(net);
  expect(plan.optimal).toBe(false);
  check(net, plan);
});

// 独立な照合用。1人ずつ支払先と送金額を1円刻みで総当たりする。
const memo = new Map<string, number>();
function exhaustive(values: number[]): number {
  const rest = values.filter((n) => n !== 0).sort((a, b) => a - b);
  if (!rest.length) return 0;
  const key = rest.join();
  if (memo.has(key)) return memo.get(key)!;
  let best = Infinity;
  for (let i = 1; i < rest.length; i++) {
    for (let amount = 1; amount <= Math.min(-rest[0], rest[i]); amount++) {
      const next = [...rest];
      next[0] += amount;
      next[i] -= amount;
      best = Math.min(best, 1 + exhaustive(next));
    }
  }
  memo.set(key, best);
  return best;
}
test("6人で各人が−3〜3円の全残高パターンを総当たりの答えと比較", () => {
  let cases = 0;
  function visit(values: number[], sum: number) {
    if (values.length === 5) {
      if (Math.abs(sum) > 3) return;
      const v = [...values, -sum];
      const plan = planTransfers(people(v));
      expect(plan.optimal).toBe(true);
      expect(plan.transfers.length).toBe(exhaustive(v));
      cases++;
      return;
    }
    for (let n = -3; n <= 3; n++) visit([...values, n], sum + n);
  }
  visit([], 0);
  expect(cases).toBe(9331);
});
