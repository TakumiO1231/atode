import { nickname } from "../../../../lib/line/links";

export const preferredRegion = "hnd1";
const headers = { "Cache-Control": "private, no-store", Vary: "Authorization" };
const empty = (status: number) => new Response(null, { status, headers });

// LINE で検証した名前だけを初期値として返す。会の参加権限には使わない。
// ID トークン、LINE ユーザーID、写真は保存もログ出力もしない。
export async function POST(request: Request) {
  const channel = process.env.LINE_CHANNEL_ID?.trim();
  if (!channel || !/^\d+$/.test(channel)) return empty(404);
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return empty(403);
  const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(
    request.headers.get("authorization") ?? "",
  )?.[1];
  if (!token || token.length > 8192) return empty(401);
  try {
    const result = await fetch("https://api.line.me/oauth2/v2.1/verify", {
      method: "POST",
      body: new URLSearchParams({ id_token: token, client_id: channel }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!result.ok) return empty(result.status === 400 ? 401 : 503);
    const data = await result.json();
    if (
      data.iss !== "https://access.line.me" ||
      data.aud !== channel ||
      !Number.isSafeInteger(data.exp) ||
      data.exp * 1000 <= Date.now()
    )
      return empty(401);
    const name = nickname(data.name);
    return name ? Response.json({ name }, { headers }) : empty(204);
  } catch {
    return empty(503);
  }
}
