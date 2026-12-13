"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import {
  Beer,
  CarTaxiFront,
  Ellipsis,
  ChevronDown,
  UserRoundPlus,
  NotebookTabs,
  ChevronRight,
  History,
  KeyRound,
  LockKeyhole,
  LockKeyholeOpen,
  Plus,
  Wallet,
  Settings2,
  ReceiptText,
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
import { Brand, Busy, Problem } from "./shell";
import {
  onlyMembersJoined,
  orderedBills,
  summaryOfBill,
} from "@/lib/bill-input";
import { historyTime } from "@/lib/history";
import { nextRoundName } from "@/lib/rounds";
import { InviteActions, InviteConfirmation } from "./invite-controls";
import { MemberEditor } from "./member-editor";
import { Settlement } from "./settlement";
import { BillForm } from "./bill-form";
import { LedgerSheet, RoundForm, GroupForm } from "./ledger-sheet";

const EventHistory = dynamic(
  () => import("./event-activity").then((m) => m.EventHistory),
  { loading: Busy },
);
const StatusForm = dynamic(
  () => import("./event-activity").then((m) => m.StatusForm),
  { loading: Busy },
);
const BillDetails = dynamic(
  () => import("./event-activity").then((m) => m.BillDetails),
  { loading: Busy },
);
const RecoverySheet = dynamic(
  () => import("./recovery").then((m) => m.RecoverySheet),
  { loading: Busy },
);

type Editor = { event: EventDetails } & (
  | { kind: "bill"; round: Round; bill?: Bill }
  | { kind: "team" | "menu" | "mine" | "all" }
  | { kind: "members"; release?: EventDetails["members"][number] }
  | { kind: "invite"; pause: boolean }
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

export function EventView({ id }: { id: string }) {
  const [event, setEvent] = useState<EventDetails>();
  const [error, setError] = useState("");
  const [updating, setUpdating] = useState(false);
  const refresh = useRef<(version?: number) => void>(() => {});

  useEffect(() => {
    let active = true;
    let channel: ReturnType<ReturnType<typeof db>["channel"]> | undefined;
    let current: AbortController | undefined;
    let last: Awaited<ReturnType<typeof loadEvent>> | undefined;
    let wakeup: number | undefined;
    let version = 0;
    let pendingVersion = 0;

    // 保存完了と同期通知が同じ変更を知らせる。どちらが先でも明細は一度だけ取得する。
    async function reload(expected?: number, checkFirst = false) {
      if (
        !active ||
        (expected && expected <= Math.max(version, pendingVersion))
      )
        return;
      window.clearTimeout(wakeup);
      current?.abort();
      current = new AbortController();
      const { signal } = current;
      pendingVersion = expected ?? 0;
      if (expected) setUpdating(true);
      try {
        const result = await loadEvent(
          id,
          signal,
          checkFirst ? last : undefined,
        );
        if (signal.aborted) return;
        last = result;
        const latest = result.data;
        version = latest.version;
        setEvent((previous) =>
          previous?.version === latest.version && previous.me === latest.me
            ? previous
            : latest,
        );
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
              if (status === "SUBSCRIBED") void reload(undefined, true);
            });
        }
      } catch (err) {
        if (signal.aborted) return;
        if (err instanceof EventError) {
          version = 0;
          last = undefined;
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
    const onFocus = () => {
      window.clearTimeout(wakeup);
      wakeup = window.setTimeout(() => void reload(undefined, true), 40);
    };
    void reload();
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) onFocus();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      active = false;
      window.clearTimeout(wakeup);
      current?.abort();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
      window.removeEventListener("pageshow", onPageShow);
      if (channel) void db().removeChannel(channel);
    };
  }, [id]);
  const retry = () => refresh.current();
  if (!event)
    return (
      <>
        <div className="board-bar">
          <Brand />
        </div>
        {error ? <Problem message={error} retry={retry} /> : <Busy />}
      </>
    );
  return (
    <EventBoard
      key={event.me}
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

function BalanceCard({
  event,
  onOpen,
  updating,
  empty,
}: {
  event: EventDetails;
  onOpen: () => void;
  updating: boolean;
  empty: boolean;
}) {
  const {
    me,
    settlement: { net, transfers, optimal },
  } = event;
  const balance = net[me] ?? 0;
  const mine = transfers.filter((t) => t.from === me || t.to === me);
  const partner =
    mine.length === 1
      ? event.allMembers.find(
          (m) => m.id === (mine[0].from === me ? mine[0].to : mine[0].from),
        )?.label
      : mine.length + "人";
  const amount = yen(balance);
  return (
    <button
      type="button"
      className="balance-card"
      onClick={onOpen}
      disabled={empty || updating}
    >
      <span>
        {balance > 0
          ? "あなたの受け取り"
          : balance < 0
            ? "あなたの支払い"
            : "あなたの精算額"}
      </span>
      <strong
        className={
          amount.length > 12 ? "huge" : amount.length > 8 ? "long" : ""
        }
      >
        {amount}
      </strong>
      <span aria-live="polite">
        {updating ? (
          "更新中…"
        ) : empty ? (
          "まだ会計がありません"
        ) : !balance ? (
          "精算はありません"
        ) : (
          <>
            {partner}
            {balance > 0 ? "から" : "へ"}
            {mine.length > 1 && (
              <>
                <span>　内訳</span>
                <ChevronRight size={16} />
              </>
            )}
          </>
        )}
      </span>
      {!optimal && <small>送金回数を簡略化した結果です</small>}
    </button>
  );
}

function BillHistory({
  event,
  editable,
  onSelect,
}: {
  event: EventDetails;
  editable: boolean;
  onSelect: (round: Round, bill: Bill) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const rows = orderedBills(event);
  const sum = rows.reduce((acc, { bill }) => acc + bill.total_yen, 0);
  return (
    <section className="bill-history">
      <div className="bill-heading">
        <h2>会計履歴</h2>
        <span>合計 {yen(sum)}</span>
      </div>
      {rows.slice(0, expanded ? rows.length : 3).map(({ round, bill }) => {
        const { payers, count, title } = summaryOfBill(bill, round, event.me);
        const Icon = /タクシー|交通費/.test(title)
          ? CarTaxiFront
          : /居酒屋|飲み|ビール/.test(title)
            ? Beer
            : ReceiptText;
        return (
          <button
            type="button"
            key={bill.id}
            className="record"
            onClick={() => onSelect(round, bill)}
          >
            <span className="record-symbol">
              <Icon size={24} strokeWidth={1.8} />
            </span>
            <span className="record-name">
              {payers}が立替
              <small>
                {[title, event.rounds.length > 1 && round.name, count + "人"]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </span>
            <strong>{yen(bill.total_yen)}</strong>
            <ChevronRight size={16} />
            <span className="sr-only">{editable ? "を編集" : "の明細"}</span>
          </button>
        );
      })}
      {rows.length > 3 && (
        <button
          type="button"
          className="history-expand"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
        >
          {expanded
            ? "履歴をたたむ"
            : "履歴をすべて見る（" + rows.length + "件）"}
          <ChevronDown size={16} />
        </button>
      )}
    </section>
  );
}

export function EventBoard({
  event,
  live,
  actions,
  onTryInvite,
}: {
  event: EventDetails;
  live?: Live;
  actions: typeof eventActions;
  onTryInvite?: () => void;
}) {
  const [editor, setEditor] = useState<Editor>();
  const error = live?.error;
  const updating = !!live?.updating;
  const retry = () => live?.refresh();
  const count = event.rounds.reduce(
    (sum, round) => sum + round.expenses.length,
    0,
  );
  const latest = event.rounds.at(-1);
  const editable = !event.closed_at;
  const organizer = !!live && event.creator[0]?.actor_member_id === event.me;
  const canAdd = editable && count < 50;
  const locked = !!error || updating;
  const joined =
    editor?.kind === "bill" && onlyMembersJoined(editor.event, event);
  const draftEvent = joined ? event : editor?.event;
  function onClose(saved: boolean) {
    setEditor(undefined);
    if (saved && draftEvent) live?.refresh(draftEvent.version + 1);
    else if (error) retry();
  }
  const stale = event.version !== draftEvent?.version;
  // 更新通知が届かない場合や、保存後に応答が途切れた場合も、書き直す前に再取得する。
  const formProps = { actions, onClose, stale, onSaveError: retry };
  const team = () => setEditor({ kind: "team", event });
  function returnToTeam(saved: boolean) {
    if (saved && draftEvent) live?.refresh(draftEvent.version + 1);
    else if (error) retry();
    team();
  }
  return (
    <>
      <header className="board-bar">
        <Brand />
        <button
          type="button"
          className="people-count"
          onClick={team}
          aria-label={"参加者" + event.members.length + "人・招待"}
        >
          <UsersRound size={21} />
          {event.members.length}人
        </button>
        <button
          type="button"
          aria-label="その他"
          onClick={() => setEditor({ kind: "menu", event })}
        >
          <Ellipsis />
        </button>
      </header>
      {error && <Problem message={error} retry={retry} />}
      <div className="event-title">
        <h1>{event.title}</h1>
        {event.closed_at && (
          <span className="tag">
            <LockKeyhole size={13} />
            終了済み
          </span>
        )}
      </div>
      {!error && (
        <BalanceCard
          event={event}
          empty={!count}
          updating={updating}
          onOpen={() => setEditor({ kind: "mine", event })}
        />
      )}
      {canAdd && latest && (
        <button
          type="button"
          className="primary new-bill"
          disabled={locked}
          onClick={() => setEditor({ kind: "bill", event, round: latest })}
        >
          <Plus strokeWidth={2.6} />
          会計を追加
        </button>
      )}
      {editable && !canAdd && (
        <p className="hint">会計の上限（50件）に達しました。</p>
      )}
      {event.closed_at && (
        <p className="hint">{historyTime(event.closed_at)} 終了（日本時間）</p>
      )}
      {editable && (!count || event.members.length === 1) && (
        <button className="people-cta" type="button" onClick={team}>
          <UserRoundPlus size={19} />
          {organizer
            ? "メンバーを追加・招待"
            : event.invite_paused
              ? "参加者・招待停止中"
              : "メンバーを招待"}
        </button>
      )}
      {editable && event.members.length === 1 && (
        <p className="solo-hint">
          {organizer
            ? "名前を先に追加すると、みんなの参加を待たずに割り勘できます。"
            : "先に会計を登録した場合は、参加後に履歴から割る人を追加できます。"}
        </p>
      )}
      {count > 0 && (
        <>
          <BillHistory
            event={event}
            editable={editable}
            onSelect={(round, bill) =>
              setEditor(
                editable
                  ? { kind: "bill", event, round, bill }
                  : { kind: "receipt", event, round, bill },
              )
            }
          />
          {!error && (
            <button
              type="button"
              className="view-all"
              disabled={updating}
              onClick={() => setEditor({ kind: "all", event })}
            >
              全員の精算を見る
              <ChevronRight size={18} />
            </button>
          )}
        </>
      )}
      {(editor?.kind === "all" || editor?.kind === "mine") && (
        <LedgerSheet heading="精算の内訳" onClose={onClose}>
          {error ? (
            <Problem message={error} retry={retry} />
          ) : updating ? (
            <Busy />
          ) : (
            <>
              <Settlement
                key={event.version + "-" + event.me}
                showEveryone={editor.kind === "all"}
                allowLine={!!live}
                title={live ? event.title : event.title + "（サンプル）"}
                closed={!!event.closed_at}
                settlement={event.settlement}
                people={event.allMembers}
                me={event.me}
              />
              <BalanceList event={event} />
            </>
          )}
        </LedgerSheet>
      )}
      {editor?.kind === "team" && (
        <LedgerSheet
          heading={"参加者　" + event.members.length + "人"}
          onClose={onClose}
        >
          {live && (
            <InviteActions
              key={event.invite_code + String(editable)}
              event={event}
              disabled={locked}
              manage={(pause) => setEditor({ kind: "invite", event, pause })}
            />
          )}
          {organizer && editable && event.members.length < 20 && (
            <button
              className="add-members"
              type="button"
              disabled={locked}
              onClick={() => setEditor({ kind: "members", event })}
            >
              <Plus size={19} />
              メンバーを追加
            </button>
          )}
          <ul className="people">
            {event.members.map((m) => (
              <li key={m.id}>
                <span>{m.seat}</span>
                <div>
                  {m.label}
                  {m.group && <small>{m.group}</small>}
                </div>
                {live && (
                  <small
                    className={
                      m.registration === "pending"
                        ? "member-status waiting"
                        : "member-status"
                    }
                  >
                    {m.registration === "pending" ? "未参加" : "参加済み"}
                  </small>
                )}
                {organizer && editable && m.registration === "claimed" && (
                  <button
                    type="button"
                    disabled={locked}
                    className="text-action release-member"
                    aria-label={m.label + "の参加を解除"}
                    onClick={() =>
                      setEditor({ kind: "members", event, release: m })
                    }
                  >
                    解除
                  </button>
                )}
              </li>
            ))}
          </ul>
          {onTryInvite && editable && event.members.length < 20 && (
            <button
              type="button"
              className="primary try-join"
              onClick={() => {
                onClose(false);
                onTryInvite();
              }}
            >
              <UserRoundPlus /> 招待画面を試す
            </button>
          )}
          {editable && (
            <button
              type="button"
              className="text-action set-groups"
              disabled={locked}
              onClick={() => setEditor({ kind: "groups", event })}
            >
              <Settings2 size={16} /> グループを設定
            </button>
          )}
        </LedgerSheet>
      )}
      {editor?.kind === "members" && live && (
        <MemberEditor
          event={editor.event}
          release={editor.release}
          disabled={locked}
          stale={stale}
          onSaveError={retry}
          onClose={returnToTeam}
        />
      )}
      {editor?.kind === "invite" && live && (
        <InviteConfirmation
          event={editor.event}
          pause={editor.pause}
          stale={stale}
          disabled={locked}
          onSaveError={retry}
          onClose={returnToTeam}
        />
      )}
      {editor?.kind === "menu" && (
        <LedgerSheet heading="その他" onClose={onClose}>
          <div className="event-actions">
            <button type="button" onClick={team}>
              <UsersRound />
              参加者・招待
            </button>
            {live && (
              <>
                <button
                  type="button"
                  onClick={() => setEditor({ kind: "history", event })}
                >
                  <History />
                  変更履歴
                </button>
                <button
                  type="button"
                  disabled={!!error}
                  onClick={() => setEditor({ kind: "recovery", event })}
                >
                  <KeyRound />
                  復旧コード
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditor(undefined);
                    retry();
                  }}
                >
                  <RefreshCw />
                  最新の情報に更新
                </button>
              </>
            )}
            {canAdd && (
              <button
                type="button"
                disabled={locked}
                onClick={() => setEditor({ kind: "round", event })}
              >
                <NotebookTabs />
                {nextRoundName(event.rounds.length)}のメンバーを先に決める
              </button>
            )}
            <button
              type="button"
              disabled={locked}
              onClick={() => setEditor({ kind: "status", event })}
            >
              {editable ? (
                <>
                  <LockKeyhole />
                  イベントを終了
                </>
              ) : (
                <>
                  <LockKeyholeOpen />
                  イベントを再開
                </>
              )}
            </button>
          </div>
        </LedgerSheet>
      )}
      {editor?.kind === "history" && (
        <EventHistory event={event} onClose={onClose} />
      )}
      {editor?.kind === "recovery" && (
        <RecoverySheet id={event.id} onDismiss={() => onClose(false)} />
      )}
      {editor?.kind === "status" && (
        <StatusForm {...formProps} event={editor.event} />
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
          {...formProps}
          event={editor.event}
          current={joined ? event : editor.event}
          round={editor.round}
          bill={editor.bill}
        />
      )}
      {editor?.kind === "groups" && (
        <GroupForm {...formProps} event={editor.event} />
      )}
      {editor?.kind === "round" && (
        <RoundForm {...formProps} event={editor.event} />
      )}
    </>
  );
}
