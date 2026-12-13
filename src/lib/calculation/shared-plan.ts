import { planTransfers, type TransferPlan } from "./transfers";

// 大人数の更新が同じサーバーに集中したときだけ、最少送金回数の探索結果を使い回す。
// 参加者ID・イベントID・名前は保持せず、並び順を固定した残高と番号だけで照合する。
export function createTransferPlanner(solve = planTransfers) {
  let previous: { values: number[]; plan: TransferPlan } | undefined;
  return (net: ReadonlyMap<string, number>): TransferPlan => {
    if (net.size < 12 || net.size > 20) return solve(net);
    const ids = [...net.keys()].sort();
    if (ids.some((id) => !id.trim()))
      throw new Error("参加者を確認してください");
    const values = ids.map((id) => net.get(id)!);
    let plan: TransferPlan;
    if (
      previous &&
      previous.values.length === values.length &&
      previous.values.every((v, i) => v === values[i])
    ) {
      plan = previous.plan;
    } else {
      // 元のIDの辞書順を維持して、同点の送金案の選び方を変えない。
      const indexed = new Map(
        values.map((v, i) => [String(i).padStart(2, "0"), v]),
      );
      plan = solve(indexed);
      if (plan.optimal) previous = { values, plan };
    }
    return {
      optimal: plan.optimal,
      transfers: plan.transfers.map(({ from, to, yen }) => ({
        from: ids[Number(from)],
        to: ids[Number(to)],
        yen,
      })),
    };
  };
}
