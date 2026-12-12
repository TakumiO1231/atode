import type { Entry } from "./types";

export function total(entries: readonly Entry[]) {
  let sum = 0;
  for (const { memberId, yen } of entries) {
    if (!memberId.trim() || !Number.isSafeInteger(yen) || yen < 0)
      throw new Error("参加者と整数円の金額を確認してください");
    sum += yen;
    if (!Number.isSafeInteger(sum)) throw new Error("金額が大きすぎます");
  }
  return sum;
}
