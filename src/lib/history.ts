import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "./supabase/database.types";

type Change = { label: string; before: string | null; after: string | null };

export function readChanges(raw: Json): Change[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((value) => {
    if (!value || Array.isArray(value) || typeof value !== "object") return [];
    const { label, before, after } = value;
    if (
      typeof label !== "string" ||
      !label ||
      !(typeof before === "string" || before === null) ||
      !(typeof after === "string" || after === null) ||
      before === after
    )
      return [];
    return [{ label, before, after }];
  });
}

const formatDate = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export function historyTime(value: string) {
  return formatDate.format(new Date(value));
}

const pageSize = 20;
// 先頭に新しい操作が追加されても、続きを取得するときに同じ項目を読み直さない。
export async function historyPage(
  client: SupabaseClient<Database>,
  id: string,
  before?: number,
) {
  let query = client
    .from("audit_logs")
    .select("id,entry_no,actor_member_id,action,summary,created_at,changes")
    .eq("event_id", id)
    .order("entry_no", { ascending: false })
    .limit(pageSize + 1);
  if (before !== undefined) query = query.lt("entry_no", before);
  const { data, error } = await query;
  if (error) throw error;
  const items = data
    .slice(0, pageSize)
    .map((item) => ({ ...item, changes: readChanges(item.changes) }));
  return { items, more: data.length > pageSize };
}
export type HistoryItem = Awaited<
  ReturnType<typeof historyPage>
>["items"][number];
