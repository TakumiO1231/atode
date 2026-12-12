import { createBrowserClient } from "./supabase/client";

export const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let browser: ReturnType<typeof createBrowserClient> | undefined;
export function db() {
  return (browser ??= createBrowserClient());
}

export class EventError extends Error {}

export function explain(reason: unknown) {
  if (reason instanceof EventError) return reason.message;
  return "接続できませんでした。通信環境を確認して、もう一度お試しください。";
}

function handleError(error: { message: string; code?: string } | null) {
  if (!error) return;
  switch (error.message) {
    case "event_full":
      throw new EventError("このイベントは定員の20人に達しました。");
    case "event_closed":
      throw new EventError("このイベントは終了しました。");
    case "invalid_invite":
      throw new EventError(
        "招待リンクが無効です。新しいリンクを受け取ってください。",
      );
    case "event_conflict":
      throw new EventError(
        "作成済みの可能性があります。ホームでイベントを確認してください。",
      );
    case "invalid_event_input":
    case "invalid_member_name":
      throw new EventError("入力した名前や文字数を確認してください。");
  }
  if (error.code === "over_request_rate_limit") {
    throw new EventError(
      "アクセスが集中しています。少し待ってからもう一度お試しください。",
    );
  }
  throw error;
}

async function hasSession() {
  const { data, error } = await db().auth.getSession();
  handleError(error);
  return Boolean(data.session);
}

let opening: Promise<void> | undefined;
async function startSession() {
  if (await hasSession()) return;
  const { error } = await db().auth.signInAnonymously();
  handleError(error);
}

function ensureSession() {
  // 同時に開かれた複数のタブで匿名ユーザーが別々に作られるのを防ぐ。
  if (!opening) {
    const task = navigator.locks
      ? navigator.locks.request("atode-session", startSession)
      : startSession();
    opening = Promise.resolve(task).finally(() => {
      opening = undefined;
    });
  }
  return opening;
}

export async function createEvent(id: string, title: string, name: string) {
  await ensureSession();
  const { data, error } = await db().rpc("create_event", {
    p_id: id,
    p_title: title,
    p_name: name,
  });
  handleError(error);
  if (!data) throw new EventError("イベントを作成できませんでした。");
  return data;
}

export async function checkInvite(code: string) {
  if (!uuid.test(code))
    throw new EventError("招待リンクを最初から最後まで開いてください。");
  await ensureSession();
  const { data, error } = await db()
    .rpc("invite_info", { p_code: code })
    .maybeSingle();
  handleError(error);
  if (!data)
    throw new EventError(
      "招待リンクが無効です。新しいリンクを受け取ってください。",
    );
  if (!data.joined_id && data.closed)
    throw new EventError("このイベントは終了しました。");
  if (!data.joined_id && data.full_event)
    throw new EventError("このイベントは定員の20人に達しました。");
  return { code, title: data.title, joinedId: data.joined_id || null };
}

export async function joinEvent(code: string, name: string) {
  await ensureSession();
  const { data, error } = await db().rpc("join_event", {
    p_code: code,
    p_name: name,
  });
  handleError(error);
  if (!data)
    throw new EventError(
      "参加できませんでした。招待リンクを確認してください。",
    );
  return data;
}

export async function loadEvents() {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )
    return [];
  if (!(await hasSession())) return [];
  const { data, error } = await db()
    .from("events")
    .select(
      "id,title,closed_at,created_at,members(id,left_at),rounds(expenses(total_yen))",
    )
    .order("created_at", { ascending: false });
  handleError(error);
  return (data ?? []).map((item) => {
    const bills = item.rounds.flatMap((round) => round.expenses);
    return {
      id: item.id,
      title: item.title,
      closed: Boolean(item.closed_at),
      count: item.members.filter((person) => !person.left_at).length,
      bills: bills.length,
      total: bills.reduce((sum, bill) => sum + bill.total_yen, 0),
    };
  });
}

export async function loadEvent(id: string) {
  const unavailable =
    "イベントを開けません。参加したブラウザで開くか、招待リンクから参加してください。";
  if (!uuid.test(id) || !(await hasSession()))
    throw new EventError(unavailable);
  const { data, error } = await db()
    .from("events")
    .select(
      "id,title,invite_code,closed_at,created_at,version,members(id,display_name,seat,left_at),rounds(id,name,position,expenses(id,slot,title,total_yen))",
    )
    .eq("id", id)
    .maybeSingle();
  handleError(error);
  if (!data) throw new EventError(unavailable);
  return {
    ...data,
    members: data.members
      .filter((member) => !member.left_at)
      .sort((a, b) => a.seat - b.seat),
    rounds: data.rounds.sort((a, b) => a.position - b.position),
  };
}

export type EventDetails = Awaited<ReturnType<typeof loadEvent>>;
export type EventSummary = Awaited<ReturnType<typeof loadEvents>>[number];
