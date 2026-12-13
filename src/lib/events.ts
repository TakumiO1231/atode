import { createBrowserClient } from "./supabase/client";
import type { Allocation, RoundingMode } from "./calculation/allocation";
import type { Unit } from "./calculation/types";
import {
  readSummaries,
  summariesUnchanged,
  type EventSummary,
} from "./event-list";
import { uuid } from "./uuid";
import { displayRecoveryCode, normalizeRecoveryCode } from "./recovery";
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
    case "code_changed":
      throw new EventError(
        "別の画面で復旧コードが更新されました。いったん閉じて、もう一度確認してください。",
      );
    case "event_changed":
      throw new EventError(
        "ほかの人が更新しました。内容を確認してから、もう一度保存してください。",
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
    case "claim_unavailable":
      throw new EventError(
        "この名前はすでに選ばれたか、登録が変更されました。最新の一覧を確認してください。",
      );
    case "already_joined":
      throw new EventError(
        "このブラウザではすでに参加しています。招待を開き直してください。",
      );
    case "release_unavailable":
      throw new EventError(
        "この人の参加は解除できません。最新の一覧を確認してください。",
      );
    case "organizer_only":
      throw new EventError("この操作はイベントの作成者だけが行えます。");
    case "invite_paused":
      throw new EventError(
        "新規参加を停止しています。作成者に確認してください。",
      );
    case "invite_limited":
      throw new EventError(
        "再発行が続いたため、1分ほど待ってからお試しください。",
      );
    case "membership_limited":
      throw new EventError(
        "作成や参加が続いたため、1分ほど待ってからお試しください。",
      );
    case "invalid_invite":
      throw new EventError(
        "この招待リンクは使えません。参加者に最新のリンクをもらってください。",
      );
    case "event_conflict":
      throw new EventError(
        "作成済みの可能性があります。ホームでイベントを確認してください。",
      );
    case "invalid_event_input":
    case "invalid_member_name":
      throw new EventError("入力した名前や文字数を確認してください。");
  }
  if (error.code === "captcha_failed") {
    throw new EventError(
      "アクセスを確認できませんでした。もう一度お試しください。",
    );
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
  const sitekey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
  let captchaToken: string | undefined;
  if (sitekey) {
    try {
      const { challenge } = await import("./supabase/turnstile");
      captchaToken = await challenge(sitekey);
    } catch {
      throw new EventError(
        "アクセスの確認が終わりませんでした。もう一度お試しください。",
      );
    }
  }
  const { error } = await db().auth.signInAnonymously({
    options: { captchaToken },
  });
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
    .rpc("invite_options", { p_code: code })
    .maybeSingle();
  handleError(error);
  if (!data)
    throw new EventError(
      "この招待リンクは使えません。参加者に最新のリンクをもらってください。",
    );
  const choices = Array.isArray(data.choices)
    ? data.choices.flatMap((item) => {
        if (
          !item ||
          typeof item !== "object" ||
          Array.isArray(item) ||
          typeof item.name !== "string" ||
          typeof item.key !== "string" ||
          !uuid.test(item.key)
        )
          return [];
        return [{ key: item.key, name: item.name }];
      })
    : [];
  // 満員でも追加済みの人は同じ枠を引き継げる。停止中も復旧コードは利用できる。
  return {
    code,
    title: data.title,
    joinedId: data.joined_id || null,
    choices,
    full: data.full_event,
    unavailable: data.paused
      ? "新規参加は停止中です。参加済みの方は復旧コードで戻れます。"
      : data.closed
        ? "このイベントは終了しました。"
        : data.full_event && !choices.length
          ? "このイベントは定員の20人に達しました。"
          : null,
  };
}

export async function addPendingMembers(event: EventDetails, names: string[]) {
  const { error } = await db().rpc("add_pending_members", {
    p_event: event.id,
    p_version: event.version,
    p_names: names,
  });
  handleError(error);
}

export async function releaseMember(event: EventDetails, id: string) {
  const { error } = await db().rpc("release_member", {
    p_event: event.id,
    p_version: event.version,
    p_member: id,
  });
  handleError(error);
}

export async function claimMember(code: string, key: string) {
  await ensureSession();
  const { data, error } = await db().rpc("claim_member", {
    p_code: code,
    p_key: key,
  });
  handleError(error);
  if (!data)
    throw new EventError(
      "参加できませんでした。招待リンクを確認してください。",
    );
  return data;
}

export async function changeInvite(event: EventDetails, pause: boolean) {
  const { error } = await db().rpc("change_invite", {
    p_event: event.id,
    p_version: event.version,
    p_pause: pause,
  });
  handleError(error);
}

export async function myRecoveryGeneration(id: string) {
  const { data, error } = await db().rpc("my_recovery_generation", {
    p_event: id,
  });
  handleError(error);
  if (data === null) throw new Error("recovery_status_unavailable");
  return data;
}

export async function issueRecoveryCode(id: string, generation: number) {
  const { data, error } = await db().rpc("issue_recovery_code", {
    p_event: id,
    p_generation: generation,
  });
  handleError(error);
  if (!data) throw new Error("recovery_code_unavailable");
  return displayRecoveryCode(data);
}

export async function recoverMember(invite: string, input: string) {
  const code = normalizeRecoveryCode(input);
  if (!code)
    throw new EventError("英数字30文字の復旧コードを入力してください。");
  if (!uuid.test(invite))
    throw new EventError("招待リンクを開き直してください。");
  await ensureSession();
  // コードを URL やブラウザの保存領域に残さない。POST の本文でのみ照合する。
  const { data, error } = await db()
    .rpc("recover_member", { p_invite: invite, p_secret: code })
    .single();
  handleError(error);
  if (data?.limited)
    throw new EventError(
      "試行回数が上限に達しました。1分後にもう一度お試しください。",
    );
  if (!data?.event_id || !uuid.test(data.event_id) || !data.replacement_code)
    throw new EventError(
      "復旧できませんでした。このイベントの最新のコードと招待リンクを確認してください。",
    );
  return {
    eventId: data.event_id,
    replacement: displayRecoveryCode(data.replacement_code),
  };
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

type Loaded<T> = { viewer: string; data: T };

export async function loadEvents(
  signal: AbortSignal,
  previous?: Loaded<EventSummary[]>,
): Promise<Loaded<EventSummary[]>> {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )
    return { viewer: "", data: [] };
  const {
    data: { session },
    error,
  } = await db().auth.getSession();
  handleError(error);
  if (!session) return { viewer: "", data: [] };
  const viewer = session.user.id;
  if (
    previous?.viewer === viewer &&
    (await summariesUnchanged(db(), previous.data, signal))
  )
    return previous;
  signal.throwIfAborted();
  return { viewer, data: await readSummaries(db(), signal) };
}

export async function loadEvent(
  id: string,
  signal: AbortSignal,
  previous?: Loaded<EventDetails>,
): Promise<Loaded<EventDetails>> {
  const unavailable =
    "イベントを開けません。参加したブラウザで開いてください。機種変更した方は招待リンクから復旧できます。";
  if (!uuid.test(id)) throw new EventError(unavailable);
  const {
    data: { session },
    error,
  } = await db().auth.getSession();
  handleError(error);
  if (!session) throw new EventError(unavailable);
  const viewer = session.user.id;
  // 同一画面の復帰・通知の再接続時だけ、本人の権限で版を照合する。
  if (previous?.viewer === viewer && previous.data.id === id) {
    const result = await db()
      .from("events")
      .select("version")
      .eq("id", id)
      .abortSignal(signal)
      .maybeSingle();
    if (!result.error && result.data?.version === previous.data.version)
      return previous;
    if (!result.error && !result.data) throw new EventError(unavailable);
  }
  signal.throwIfAborted();
  const response = await fetch("/api/event?id=" + id, {
    signal,
    headers: { Authorization: "Bearer " + session.access_token },
    cache: "no-store",
    redirect: "error",
  });
  if ([401, 403, 404].includes(response.status))
    throw new EventError(unavailable);
  if (!response.ok) throw new Error("event_load_failed");
  return { viewer, data: eventDetails(await response.json()) };
}

export function eventDetails(data: EventSnapshot) {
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

export type EventDetails = ReturnType<typeof eventDetails>;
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

export async function addRoundWithExpense(
  event: EventDetails,
  name: string,
  ids: string[],
  bill: Omit<DraftBill, "round_id">,
) {
  const { error } = await db().rpc("add_round_with_expense", {
    p_event: event.id,
    p_version: event.version,
    p_name: name,
    p_members: ids,
    p_bill: bill,
  });
  handleError(error);
}

export const eventActions = {
  saveExpense,
  setEventClosed,
  addRound,
  addRoundWithExpense,
  setGroups,
};
