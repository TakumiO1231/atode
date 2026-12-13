import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/database.types";

type Summaries = Database["public"]["Functions"]["my_event_summaries"];
export type EventSummary = Summaries["Returns"][number];
export type EventFilter = "all" | "active" | "closed";
export type EventListOptions = {
  filter: EventFilter;
  query: string;
  oldestFirst: boolean;
};

// 作成日時は精度を落とさずそのまま次のリクエストに渡す。101件目は続きの有無の確認用。
const batch = 100;

// 通知がつながるまでの変更を確認する。集計と同じ最終操作時刻だけを照合する。
export async function summariesUnchanged(
  client: SupabaseClient<Database>,
  items: EventSummary[],
  signal: AbortSignal,
) {
  if (!items.length || items.length >= batch) return false;
  const { data, error } = await client
    .from("events")
    .select("id,closed_at,audit_logs(created_at)")
    .order("created_at", { referencedTable: "audit_logs", ascending: false })
    .limit(1, { referencedTable: "audit_logs" })
    .limit(items.length + 1)
    .abortSignal(signal);
  if (error || data.length !== items.length) return false;
  const saved = new Map(items.map((item) => [item.id, item]));
  return data.every((row) => {
    const item = saved.get(row.id);
    return (
      item &&
      item.closed === !!row.closed_at &&
      item.activity_at === (row.closed_at ?? row.audit_logs[0]?.created_at)
    );
  });
}

export async function readSummaries(
  client: SupabaseClient<Database>,
  signal?: AbortSignal,
) {
  const items: EventSummary[] = [];
  let cursor: Summaries["Args"] = {};
  while (true) {
    const request = client.rpc("my_event_summaries", cursor);
    if (signal) request.abortSignal(signal);
    const { data, error } = await request;
    if (error) throw error;
    const rows = data.slice(0, batch);
    for (const row of rows) {
      // 不完全な応答を0円として見せない。
      if (
        !Number.isSafeInteger(row.total_yen) ||
        row.total_yen < 0 ||
        !Number.isSafeInteger(row.my_net_yen) ||
        Math.abs(row.my_net_yen) > row.total_yen ||
        !Number.isFinite(Date.parse(row.activity_at))
      ) {
        throw new Error("invalid_event_summary");
      }
      items.push(row);
    }
    if (data.length <= batch) return items;
    const last = rows[batch - 1];
    if (last.id === cursor.p_before_id) throw new Error("invalid_event_cursor");
    cursor = { p_before_created: last.created_at, p_before_id: last.id };
  }
}

function searchText(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

export function eventList(items: EventSummary[], options: EventListOptions) {
  const word = searchText(options.query);
  const matches = items.filter(
    (item) => !word || searchText(item.title).includes(word),
  );
  const closed = matches.filter((item) => item.closed).length;
  const counts = {
    all: matches.length,
    active: matches.length - closed,
    closed,
  };
  const sorted = matches.filter(
    (item) =>
      options.filter === "all" || item.closed === (options.filter === "closed"),
  );
  sorted.sort((a, b) => {
    const byTime = Date.parse(b.activity_at) - Date.parse(a.activity_at);
    return (
      (options.oldestFirst ? -1 : 1) * (byTime || b.id.localeCompare(a.id))
    );
  });
  return { counts, sorted };
}

export function personalAmount(item: EventSummary) {
  if (!item.bill_count) return { kind: "empty", label: "会計なし" };
  if (!item.my_net_yen) return { kind: "even", label: "精算不要" };
  return item.my_net_yen > 0
    ? { kind: "credit", label: "受け取り" }
    : { kind: "debit", label: "支払い" };
}
