import { createBrowserClient } from "./supabase/client";
import type { Allocation, RoundingMode } from "./calculation/allocation";
import type { Unit } from "./calculation/types";
import { uuid } from "./uuid";
import type { EventSnapshot } from "./supabase/event-snapshot";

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
    case "event_changed":
      throw new EventError(
        "ほかの人が更新しました。最新の内容を確認してから、もう一度入力してください。",
      );
    case "expense_limit":
      throw new EventError("1イベントに登録できる会計は50件までです。");
    case "expense_missing":
      throw new EventError(
        "会計が見つかりません。最新の内容を確認してください。",
      );
    case "invalid_round":
      throw new EventError("会の名前を1〜40文字で入力してください。");
    case "invalid_participants":
    case "not_a_member":
      throw new EventError(
        "参加者が変わりました。最新の参加者を確認してください。",
      );
    case "invalid_groups":
      throw new EventError("グループ名は24文字以内で入力してください。");
    case "allocation_mismatch":
    case "amount_mismatch":
    case "invalid_recipient":
    case "invalid_expense":
      throw new EventError(
        "会計を保存できません。金額と端数の設定を確認してください。",
      );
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
  if (!uuid.test(id)) throw new EventError(unavailable);
  const {
    data: { session },
    error,
  } = await db().auth.getSession();
  handleError(error);
  if (!session) throw new EventError(unavailable);
  const response = await fetch("/api/event?id=" + id, {
    headers: { Authorization: "Bearer " + session.access_token },
    cache: "no-store",
    redirect: "error",
  });
  if ([401, 403, 404].includes(response.status))
    throw new EventError(unavailable);
  if (!response.ok) throw new Error("event_load_failed");
  const data: EventSnapshot = await response.json();
  const members = data.members
    .map((member) => ({
      ...member,
      group: data.groups.find((g) => g.id === member.group_id)?.name ?? "",
      label:
        member.display_name +
        (member.id === data.me
          ? "（自分）"
          : data.members.some(
                (m) =>
                  m.id !== member.id && m.display_name === member.display_name,
              )
            ? "（" + member.seat + "）"
            : ""),
    }))
    .sort((a, b) => a.seat - b.seat);
  return {
    ...data,
    members: members.filter((m) => !m.left_at),
    allMembers: members,
    rounds: data.rounds
      .sort((a, b) => a.position - b.position)
      .map((round) => ({
        ...round,
        expenses: round.expenses.sort((a, b) => a.slot - b.slot),
        people: members.filter((m) =>
          round.round_members.some((row) => row.member_id === m.id),
        ),
      })),
  };
}

export type EventDetails = Awaited<ReturnType<typeof loadEvent>>;
export type EventSummary = Awaited<ReturnType<typeof loadEvents>>[number];
export type Round = EventDetails["rounds"][number];
export type Bill = Round["expenses"][number];
export type DraftBill = {
  id: string;
  title: string;
  round_id: string;
  total_yen: number;
  rounding_mode: RoundingMode;
  rounding_unit: Unit;
  remainder_member_id: string | null;
  entries: Allocation[];
};

export async function saveExpense(
  event: EventDetails,
  bill: DraftBill,
  edit: boolean,
) {
  const { error } = await db().rpc("save_expense", {
    p_event: event.id,
    p_version: event.version,
    p_bill: bill,
    p_edit: edit,
  });
  handleError(error);
}

export async function addRound(
  event: EventDetails,
  name: string,
  ids: string[],
) {
  const { error } = await db().rpc("add_round", {
    p_event: event.id,
    p_version: event.version,
    p_name: name,
    p_members: ids,
  });
  handleError(error);
}

export async function setGroups(
  event: EventDetails,
  groups: Record<string, string>,
) {
  const { error } = await db().rpc("set_groups", {
    p_event: event.id,
    p_version: event.version,
    p_groups: groups,
  });
  handleError(error);
}

export async function setEventClosed(event: EventDetails, closed: boolean) {
  const { error } = await db().rpc("set_event_closed", {
    p_event: event.id,
    p_version: event.version,
    p_closed: closed,
  });
  handleError(error);
}
