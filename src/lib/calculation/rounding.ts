import type { Entry } from "./types";
import { total } from "./validation";

// 端数が生じた会計で使用。最大立替額が同じ場合は画面で選択する。
export function remainderCandidates(payments: readonly Entry[]) {
  if (!total(payments)) throw new Error("立替額を入力してください");
  const amounts = new Map<string, number>();
  for (const { memberId, yen } of payments)
    amounts.set(memberId, (amounts.get(memberId) ?? 0) + yen);
  const max = Math.max(...amounts.values());
  return [...amounts].filter(([, yen]) => yen === max).map(([id]) => id);
}
