import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { readEventSnapshot, type EventSnapshot } from "./event-snapshot";

type Client = SupabaseClient<Database>;

// 同じイベントの明細取得中に別の参加者がアクセスしたときだけ、進行中の読み取りをまとめる。
// 認証情報や結果を次のリクエスト用にキャッシュしない。
export function createLiveEventReader() {
  const pending = new Map<string, Promise<EventSnapshot | null>>();

  return async function read(
    client: Client,
    id: string,
  ): Promise<EventSnapshot | null> {
    const running = pending.get(id);
    if (!running) {
      const task = readEventSnapshot(client, id);
      pending.set(id, task);
      try {
        return await task;
      } finally {
        pending.delete(id);
      }
    }

    // 全明細は参加中の人に共通。毎回、呼出元自身のRLSと参加者IDで再確認する。
    const [access, identity] = await Promise.all([
      client
        .from("events")
        .select("id,version,created_at")
        .eq("id", id)
        .maybeSingle(),
      client.rpc("my_member_id", { p_event: id }),
    ]);
    if ([access.status, identity.status].some((s) => s === 401 || s === 403))
      return null;
    if (access.error || identity.error) throw new Error("event_read_failed");
    if (!access.data || access.data.id !== id || !identity.data) return null;

    const shared = await running.catch(() => null);
    if (
      !shared ||
      shared.id !== id ||
      shared.version !== access.data.version ||
      shared.created_at !== access.data.created_at
    ) {
      // 先行した要求の権限がない場合や版が異なる場合は、自分の権限で全件取得する。
      return readEventSnapshot(client, id);
    }
    const me = identity.data;
    if (!shared.members.some((m) => m.id === me && !m.left_at)) return null;
    return { ...shared, me };
  };
}
