import { expect, test } from "vitest";
import { balances } from "./balance";
import { remainderCandidates } from "./rounding";
const a = (yen: number) => ({ memberId: "A", yen });
const b = (yen: number) => ({ memberId: "B", yen });
const c = (yen: number) => ({ memberId: "C", yen });

test("二次会の不参加者には加算せず、会計をまたいで相殺する", () => {
  const net = balances([
    { payments: [a(3000)], allocations: [a(1000), b(1000), c(1000)] },
    { payments: [b(4000)], allocations: [a(2000), b(2000)] },
  ]);
  expect(Object.fromEntries(net)).toEqual({ A: 0, B: 1000, C: -1000 });
});
test("複数立替と負担除外", () => {
  expect(
    Object.fromEntries(
      balances([{ payments: [a(700), b(300)], allocations: [b(1000)] }]),
    ),
  ).toEqual({ A: 700, B: -700 });
});
test("立替合計が同額なら全候補を返す", () => {
  expect(remainderCandidates([a(500), b(800), a(300), c(400)])).toEqual([
    "A",
    "B",
  ]);
});
test("最大立替者が一人", () =>
  expect(remainderCandidates([a(500), b(800)])).toEqual(["B"]));
test("不一致を拒否", () =>
  expect(() =>
    balances([{ payments: [a(5)], allocations: [b(4)] }]),
  ).toThrow());
test.each([-1, 0.5, NaN, Infinity, 2 ** 53])("不正金額 %s を拒否", (yen) => {
  expect(() =>
    balances([{ payments: [a(yen)], allocations: [b(yen)] }]),
  ).toThrow();
});
