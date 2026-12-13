import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { balances } from "../calculation/balance";
import { createTransferPlanner } from "../calculation/shared-plan";

const planTransfers = createTransferPlanner();

// 表示する会計と同じ読み取り結果で計算する。ブラウザから金額や送金先を受け取らない。
export async function readEventSnapshot(
  client: SupabaseClient<Database>,
  id: string,
) {
  const [result, identity] = await Promise.all([
    client
      .from("events")
      .select(
        "id,title,invite_code,invite_paused,closed_at,created_at,version,creator:audit_logs(actor_member_id),groups(id,name),members(id,display_name,seat,left_at,group_id,registration),rounds(id,name,position,round_members(member_id),expenses(id,slot,title,total_yen,rounding_unit,rounding_mode,remainder_member_id,payments(member_id,yen),allocations(member_id,yen,weight,fixed_yen)))",
      )
      .eq("id", id)
      // 作成者はイベントの全員に共通。明細と一緒に作成履歴の参加者IDだけを取得する。
      .eq("creator.action", "event_created")
      .limit(1, { referencedTable: "creator" })
      .maybeSingle(),
    client.rpc("my_member_id", { p_event: id }),
  ]);

  if (
    [result.status, identity.status].some(
      (status) => status === 401 || status === 403,
    )
  )
    return null;
  if (result.error || identity.error) throw new Error("event_read_failed");
  const data = result.data;
  if (
    !data ||
    !identity.data ||
    !data.members.some((m) => m.id === identity.data && !m.left_at)
  )
    return null;

  return {
    ...data,
    me: identity.data,
    settlement: settleBills(
      data.members,
      data.rounds.flatMap((r) => r.expenses),
    ),
  };
}

type Entry = { member_id: string; yen: number };
type Expense = { total_yen: number; payments: Entry[]; allocations: Entry[] };

export function settleBills(members: { id: string }[], bills: Expense[]) {
  const known = new Set(members.map((m) => m.id));
  const entry = ({ member_id, yen }: { member_id: string; yen: number }) => {
    if (!known.has(member_id)) throw new Error("unknown_member");
    return { memberId: member_id, yen };
  };
  const net = balances(
    bills.map((bill) => {
      if (bill.total_yen !== bill.payments.reduce((sum, p) => sum + p.yen, 0))
        throw new Error("incorrect_total");
      return {
        payments: bill.payments.map(entry),
        allocations: bill.allocations.map(entry),
      };
    }),
  );
  return { net: Object.fromEntries(net), ...planTransfers(net) };
}
export type EventSnapshot = NonNullable<
  Awaited<ReturnType<typeof readEventSnapshot>>
>;
