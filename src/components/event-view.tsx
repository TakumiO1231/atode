"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  History,
  KeyRound,
  LockKeyhole,
  LockKeyholeOpen,
  Plus,
  Wallet,
  Settings2,
  Copy,
  ReceiptText,
  Share2,
  UsersRound,
  RefreshCw,
} from "lucide-react";
import {
  db,
  explain,
  EventError,
  eventActions,
  loadEvent,
  type EventDetails,
  type Round,
  type Bill,
} from "@/lib/events";
import { Busy, Problem } from "./shell";
import { EventHistory, StatusForm, BillDetails } from "./event-activity";
import { RecoverySheet } from "./recovery";
import { historyTime } from "@/lib/history";
import { nextRoundName } from "@/lib/rounds";
import { Settlement } from "./settlement";
import { BillForm } from "./bill-form";
import { RoundForm, GroupForm } from "./ledger-sheet";

type Editor = { event: EventDetails } & (
  | { kind: "bill"; round: Round; bill?: Bill }
  | { kind: "history" }
  | { kind: "recovery" }
  | { kind: "status" }
  | { kind: "receipt"; round: Round; bill: Bill }
  | { kind: "groups" }
  | { kind: "round" }
);
const yen = (n: number) => "¥" + Math.abs(n).toLocaleString("ja-JP");

function BalanceList({ event }: { event: EventDetails }) {
  const { net } = event.settlement;
  const people = event.allMembers
    .filter((m) => !m.left_at || net[m.id])
    .sort((a, b) => Number(b.id === event.me) - Number(a.id === event.me));
  return (
    <section className="panel section balances">
      <h2>
        <Wallet />
        みんなの精算額<small>全会計の合計</small>
      </h2>
      <ul>
        {people.map((m) => {
          const value = net[m.id] ?? 0;
          return (
            <li key={m.id} className={m.id === event.me ? "own" : ""}>
              <span>{m.label}</span>
              <small
                className={value > 0 ? "credit" : value < 0 ? "debit" : ""}
              >
                {value > 0 ? "受け取り" : value < 0 ? "支払い" : "精算不要"}
              </small>
              <b>{yen(value)}</b>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function InviteButtons({ event }: { event: EventDetails }) {
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState("");
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 3000);
    return () => clearTimeout(timer);
  }, [copied]);
  async function invite(share: boolean) {
    const url = location.origin + "/join#" + event.invite_code;
    try {
      if (share && navigator.share) {
        await navigator.share({
          text: event.closed_at
            ? "「" + event.title + "」の精算結果を確認してください。"
            : "「" + event.title + "」の割り勘に参加しよう！",
          url,
        });
      } else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
      }
      setFallback("");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setFallback(url);
    }
  }
  return (
    <>
      <div className="invite-actions">
        <button
          className="primary"
          onClick={() => invite(false)}
          aria-live="polite"
        >
          {copied ? (
            <>
              <Check />
              コピーしました
            </>
          ) : (
            <>
              <Copy />
              {event.closed_at
                ? "参加者用リンクをコピー"
                : "招待リンクをコピー"}
            </>
          )}
        </button>
        <button className="secondary" onClick={() => invite(true)}>
          <Share2 />
          共有
        </button>
      </div>
      {fallback && (
        <label className="copy-fallback">
          このリンクをコピーして送ってください
          <input readOnly value={fallback} onFocus={(e) => e.target.select()} />
        </label>
      )}
      <p className="hint">
        {event.closed_at
          ? "参加済みの方はこのリンクで閲覧・復旧できます。再開すると新規参加もできるので、参加者だけに送ってください。"
          : "このイベントの全会計を参加者同士で共有します。招待リンクは参加する人だけに送ってください。"}
      </p>
    </>
  );
}

export function EventView({ id }: { id: string }) {
  const [event, setEvent] = useState<EventDetails>();
  const [error, setError] = useState("");
  const [updating, setUpdating] = useState(false);
  const refresh = useRef<(version?: number) => void>(() => {});

  useEffect(() => {
    let active = true;
    let channel: ReturnType<ReturnType<typeof db>["channel"]> | undefined;
    let current: AbortController | undefined;
    let version = 0;
    let pendingVersion = 0;

    // 保存完了と同期通知が同じ変更を知らせる。どちらが先でも明細は一度だけ取得する。
    async function reload(expected?: number) {
      if (
        !active ||
        (expected && expected <= Math.max(version, pendingVersion))
      )
        return;
      current?.abort();
      current = new AbortController();
      const { signal } = current;
      pendingVersion = expected ?? 0;
      if (expected) setUpdating(true);
      try {
        const latest = await loadEvent(id, signal);
        if (signal.aborted) return;
        version = latest.version;
        setEvent(latest);
        setError("");
        if (!channel) {
          channel = db()
            .channel("event-" + id)
            .on(
              "postgres_changes",
              {
                event: "UPDATE",
                schema: "public",
                table: "events",
                filter: "id=eq." + id,
              },
              ({ new: change }) => {
                void reload(change.version);
              },
            )
            .subscribe((status) => {
              // 接続が確立するまでの変更や、切断中の変更も取得する。
              if (status === "SUBSCRIBED") void reload();
            });
        }
      } catch (err) {
        if (signal.aborted) return;
        if (err instanceof EventError) {
          version = 0;
          setEvent(undefined);
        }
        setError(explain(err));
      } finally {
        if (!signal.aborted) {
          pendingVersion = 0;
          setUpdating(false);
        }
      }
    }

    refresh.current = reload;
    const onFocus = () => void reload();
    void reload();
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) onFocus();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      active = false;
      current?.abort();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
      window.removeEventListener("pageshow", onPageShow);
      if (channel) void db().removeChannel(channel);
    };
  }, [id]);
  const retry = () => refresh.current();
  if (!event)
    return error ? <Problem message={error} retry={retry} /> : <Busy />;
  return (
    <EventBoard
      event={event}
      live={{ error, updating, refresh: (version) => refresh.current(version) }}
      actions={eventActions}
    />
  );
}

type Live = {
  error: string;
  updating: boolean;
  refresh: (version?: number) => void;
};

export function EventBoard({
  event,
  live,
  actions,
}: {
  event: EventDetails;
  live?: Live;
  actions: typeof eventActions;
}) {
  const [editor, setEditor] = useState<Editor>();
  const error = live?.error;
  const updating = live?.updating;
  const retry = () => live?.refresh();
  const bills = event.rounds.flatMap((round) => round.expenses);
  const sum = bills.reduce((value, expense) => value + expense.total_yen, 0);
  const latest = event.rounds.at(-1);
  const editable = !event.closed_at;
  const canAdd = editable && bills.length < 50;
  const names = new Map(event.allMembers.map((m) => [m.id, m.label]));
  function onClose(saved: boolean) {
    setEditor(undefined);
    if (saved && editor) live?.refresh(editor.event.version + 1);
    else if (error) retry();
  }
  const stale = event.version !== editor?.event.version;
  return (
    <>
      {error && <Problem message={error} retry={retry} />}
      <section className="event-info">
        <div className="flex justify-between items-center gap-3">
          <h1>{event.title}</h1>
          {live && (
            <button
              className="reload"
              aria-label="最新の情報に更新"
              onClick={retry}
            >
              <RefreshCw size={18} />
            </button>
          )}
        </div>
        <p>
          {event.closed_at
            ? "終了済み　·　" + event.members.length + "人"
            : event.members.length + "人が参加中"}
          　·　会計 {bills.length}件
        </p>
        <div className="amount">
          <span>会計合計</span>
          {yen(sum)}
        </div>
        {canAdd && latest && (
          <button
            className="primary add-bill"
            onClick={() => setEditor({ kind: "bill", event, round: latest })}
          >
            <Plus />
            会計を追加
          </button>
        )}
        {canAdd && bills.length > 0 && (
          <p className="round-hint">
            {nextRoundName(event.rounds.length)}の会計もここから入力できます
          </p>
        )}
        {editable && !canAdd && <p>会計の上限（50件）に達しました。</p>}
        {event.closed_at && (
          <p className="closed-info">
            <LockKeyhole size={15} />
            {historyTime(event.closed_at)} 終了（日本時間）
          </p>
        )}
      </section>
      <div className="activity-actions">
        {live && (
          <>
            <button
              type="button"
              onClick={() => setEditor({ kind: "history", event })}
            >
              <History size={17} />
              変更履歴
            </button>
            <button
              type="button"
              disabled={!!error}
              onClick={() => setEditor({ kind: "recovery", event })}
            >
              <KeyRound size={16} />
              復旧コード
            </button>
          </>
        )}
        <button
          type="button"
          disabled={updating || !!error}
          onClick={() => setEditor({ kind: "status", event })}
        >
          {editable ? (
            <>
              <LockKeyhole size={16} />
              イベントを終了
            </>
          ) : (
            <>
              <LockKeyholeOpen size={16} />
              イベントを再開
            </>
          )}
        </button>
      </div>
      {!error &&
        (updating ? (
          <Busy />
        ) : (
          bills.length > 0 && (
            <>
              <Settlement
                key={event.version + "-" + event.me}
                title={live ? event.title : event.title + "（サンプル）"}
                closed={!!event.closed_at}
                settlement={event.settlement}
                people={event.allMembers}
                me={event.me}
              />
              <BalanceList event={event} />
            </>
          )
        ))}
      <section className="panel section ledger-list">
        <h2>
          <ReceiptText />
          会計一覧<small>{bills.length} / 50件</small>
        </h2>
        {event.rounds.map((round) => (
          <div key={round.id} className="round">
            <div className="section-heading">
              <h3>
                {round.name}
                <small>{round.people.length}人</small>
              </h3>
              {canAdd && round !== latest && (
                <button
                  className="text-action"
                  aria-label={round.name + "に会計を追加"}
                  onClick={() => setEditor({ kind: "bill", event, round })}
                >
                  <Plus size={16} />
                  会計を追加
                </button>
              )}
            </div>
            {round.expenses.length === 0 ? (
              <p className="hint">会計はまだありません。</p>
            ) : (
              round.expenses.map((bill) => (
                <button
                  key={bill.id}
                  className="bill-row"
                  onClick={() =>
                    setEditor(
                      editable
                        ? { kind: "bill", event, round, bill }
                        : { kind: "receipt", event, round, bill },
                    )
                  }
                >
                  <span>
                    {bill.title}
                    <small>
                      {bill.payments
                        .map((p) => names.get(p.member_id))
                        .join("、")}
                      が立替
                    </small>
                  </span>
                  <b>{yen(bill.total_yen)}</b>
                  <ChevronRight size={17} />
                </button>
              ))
            )}
          </div>
        ))}
        {canAdd && (
          <button
            className="secondary add-round"
            onClick={() => setEditor({ kind: "round", event })}
          >
            <Plus />
            {nextRoundName(event.rounds.length)}のメンバーを先に決める
          </button>
        )}
      </section>
      <section className="panel section">
        <h2>
          <UsersRound />
          参加者 <small>{event.members.length} / 20人</small>
        </h2>
        <ul className="people">
          {event.members.map((m) => (
            <li key={m.id}>
              <span>{m.seat}</span>
              <div>
                {m.label}
                {m.group && <small>{m.group}</small>}
              </div>
            </li>
          ))}
        </ul>
        {editable && (
          <button
            className="text-action set-groups"
            onClick={() => setEditor({ kind: "groups", event })}
          >
            <Settings2 size={16} />
            グループを設定
          </button>
        )}
        {live && <InviteButtons key={String(editable)} event={event} />}
      </section>
      {editor?.kind === "history" && (
        <EventHistory event={event} onClose={onClose} />
      )}
      {editor?.kind === "recovery" && (
        <RecoverySheet id={event.id} onDismiss={() => onClose(false)} />
      )}
      {editor?.kind === "status" && (
        <StatusForm
          actions={actions}
          event={editor.event}
          onClose={onClose}
          stale={stale}
        />
      )}
      {editor?.kind === "receipt" && (
        <BillDetails
          onClose={onClose}
          stale={stale}
          round={editor.round}
          bill={editor.bill}
        />
      )}
      {editor?.kind === "bill" && (
        <BillForm
          actions={actions}
          event={editor.event}
          round={editor.round}
          bill={editor.bill}
          stale={stale}
          onClose={onClose}
        />
      )}
      {editor?.kind === "groups" && (
        <GroupForm
          actions={actions}
          event={editor.event}
          stale={stale}
          onClose={onClose}
        />
      )}
      {editor?.kind === "round" && (
        <RoundForm
          actions={actions}
          event={editor.event}
          stale={stale}
          onClose={onClose}
        />
      )}
    </>
  );
}
