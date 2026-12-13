import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { createLiveEventReader } from "@/lib/supabase/live-event";
import { uuid } from "@/lib/uuid";

export const preferredRegion = "hnd1";
const readEventSnapshot = createLiveEventReader();

const headers = { "Cache-Control": "private, no-store", Vary: "Authorization" };
const empty = (status: number) => new Response(null, { status, headers });

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  const token = /^Bearer ([^\s,]+)$/i.exec(
    request.headers.get("authorization") ?? "",
  )?.[1];
  if (!token) return empty(401);
  if (!id || !uuid.test(id)) return empty(404);
  const project = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!project || !key) return empty(503);
  try {
    // リクエストごとに参加者自身の認証情報を渡し、Supabase側で認証とRLSを適用。
    const client = createClient<Database>(project, key, {
      accessToken: async () => token,
    });
    const snapshot = await readEventSnapshot(client, id);
    if (!snapshot) return empty(404);
    return Response.json(snapshot, { headers });
  } catch {
    // 認証情報、会計データ、内部エラーはレスポンスに含めない。
    return empty(503);
  }
}
