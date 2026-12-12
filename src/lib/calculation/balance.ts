import type { Expense } from "./types";
import { total } from "./validation";

// 正の残高は受取額、負の残高は支払額。負担額は会計ごとに確定した値を使う。
export function balances(expenses: readonly Expense[]) {
  const result = new Map<string, number>();
  for (const { payments, allocations } of expenses) {
    if (total(payments) !== total(allocations))
      throw new Error("立替額と負担額が一致しません");
    for (const [rows, sign] of [
      [payments, 1],
      [allocations, -1],
    ] as const) {
      for (const { memberId, yen } of rows) {
        const next = (result.get(memberId) ?? 0) + sign * yen;
        if (!Number.isSafeInteger(next)) throw new Error("残高が大きすぎます");
        result.set(memberId, next);
      }
    }
  }
  return result;
}
