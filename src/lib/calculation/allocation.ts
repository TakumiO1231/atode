import { remainderCandidates } from "./rounding";
import type { Unit } from "./types";

export type RoundingMode = "floor" | "nearest" | "ceil";
export type Share = {
  member_id: string;
  paid: number;
  fixed_yen: number;
  weight: number;
};
export type Allocation = Share & { yen: number };
export const maxYen = 2147483647;

function integer(value: number, max: number) {
  return Number.isInteger(value) && value >= 0 && value <= max;
}

// 金額は円、比率は整数。サーバーも同じ整数演算で検算する。
export function allocate(
  amount: number,
  shares: Share[],
  unit: Unit,
  mode: RoundingMode,
  selected: string | null,
) {
  if (!integer(amount, maxYen) || !amount)
    throw new Error("合計金額を1円以上の整数で入力してください。");
  if (
    ![1, 100, 500, 1000].includes(unit) ||
    !["floor", "nearest", "ceil"].includes(mode)
  )
    throw new Error("端数の設定を確認してください。");
  if (
    !shares.length ||
    shares.length > 20 ||
    new Set(shares.map((s) => s.member_id)).size !== shares.length
  )
    throw new Error("参加者を確認してください。");
  let paid = 0,
    fixed = 0,
    weights = 0;
  for (const share of shares) {
    if (!integer(share.paid, maxYen) || !integer(share.fixed_yen, maxYen))
      throw new Error("立替額と固定額は0円以上の整数で入力してください。");
    if (!integer(share.weight, 10000))
      throw new Error("比率は0〜10,000の整数で入力してください。");
    paid += share.paid;
    fixed += share.fixed_yen;
    weights += share.weight;
  }
  if (amount !== paid)
    throw new Error(
      "立替額が合計より" +
        Math.abs(paid - amount).toLocaleString("ja-JP") +
        "円" +
        (paid > amount ? "多いです。" : "不足しています。"),
    );
  if (fixed > amount) throw new Error("固定額の合計が会計金額を超えています。");
  if (!weights && fixed !== amount)
    throw new Error(
      "残額を分ける人の比率を1以上にするか、固定額の合計を会計金額に合わせてください。",
    );

  const divisor = Math.max(1, weights) * unit;
  const offset =
    mode === "ceil"
      ? divisor - 1
      : mode === "nearest"
        ? Math.floor(divisor / 2)
        : 0;
  const entries = shares.map((share) => ({
    ...share,
    yen:
      share.fixed_yen +
      Math.floor(((amount - fixed) * share.weight + offset) / divisor) * unit,
  }));
  const difference = amount - entries.reduce((sum, line) => sum + line.yen, 0);
  const candidates = difference
    ? remainderCandidates(
        shares
          .filter((s) => s.paid > 0)
          .map((s) => ({ memberId: s.member_id, yen: s.paid })),
      )
    : [];
  const eligible = candidates.filter((id) =>
    entries.some(
      (e) =>
        e.member_id === id && e.weight > 0 && e.yen + difference >= e.fixed_yen,
    ),
  );
  const recipient =
    candidates.length === 1
      ? candidates[0]
      : selected && eligible.includes(selected)
        ? selected
        : null;
  let error = "";
  if (difference !== 0) {
    if (!eligible.length)
      error =
        "最大立替者で端数を調整できません。比率か丸め方を変更してください。";
    else if (!recipient)
      error = "同額の立替者から端数を引き受ける人を選んでください。";
    else entries.find((s) => s.member_id === recipient)!.yen += difference;
  }
  return { entries, difference, recipient, candidates, eligible, error };
}
