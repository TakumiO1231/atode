"use client";

import { useEffect, useState } from "react";
import {
  ChevronDown,
  LockKeyhole,
  LockKeyholeOpen,
  ReceiptText,
  Settings2,
  UsersRound,
  CalendarPlus,
  ShieldCheck,
} from "lucide-react";
import { db, type EventDetails, type Bill, type Round } from "@/lib/events";
import { historyPage, historyTime, type HistoryItem } from "@/lib/history";
import { LedgerSheet, type EditorProps } from "./ledger-sheet";
import { Busy, Problem } from "./shell";

const yen = (number: number) => "¥" + number.toLocaleString("ja-JP");
const icons: Record<string, typeof ReceiptText> = {
  event_created: CalendarPlus,
  member_joined: UsersRound,
  member_recovered: ShieldCheck,
  invite_renewed: ShieldCheck,
  invite_paused: LockKeyhole,
  round_created: CalendarPlus,
  groups_changed: Settings2,
  event_closed: LockKeyhole,
  event_reopened: LockKeyholeOpen,
};

export function StatusForm({
  event,
  onClose,
  stale,
  actions,
  onSaveError,
}: EditorProps) {
  const closing = !event.closed_at;
  const bills = event.rounds.flatMap((r) => r.expenses);
  const total = bills.reduce((sum, b) => sum + b.total_yen, 0);
  return (
    <LedgerSheet
      heading={
        closing ? "イベントを終了しますか？" : "イベントを再開しますか？"
      }
      onClose={onClose}
      onSaveError={onSaveError}
      stale={stale}
      button={closing ? "終了する" : "再開する"}
      save={() => actions.setEventClosed(event, closing)}
    >
      <div className="status-summary">
        <strong>{event.title}</strong>
        <span>
          {event.members.length}人・会計{bills.length}件・合計 {yen(total)}
        </span>
      </div>
      <p className="status-message">
        {closing
          ? "会計の追加・編集と新規参加を停止します。参加者は引き続き会計、精算結果、変更履歴を確認できます。"
          : event.invite_paused
            ? "会計を編集できるようにします。新規参加は停止したままです。"
            : "参加者全員が会計を編集できる状態に戻し、招待リンクからの新規参加を受け付けます。"}
      </p>
      <p className="hint">
        {closing
          ? "参加者は誰でも再開できます。終了してもデータは消えません。"
          : "精算結果は暫定に戻ります。すでに共有した内容は自動で更新されません。"}
      </p>
      <button
        className="cancel-status text-action"
        type="button"
        onClick={() => onClose(false)}
      >
        キャンセル
      </button>
    </LedgerSheet>
  );
}

function HistoryRows({ event }: { event: EventDetails }) {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [cursor, setCursor] = useState<{ before?: number }>({});
  const names = new Map(event.allMembers.map((p) => [p.id, p.label]));
  useEffect(() => {
    let alive = true;
    historyPage(db(), event.id, cursor.before)
      .then((page) => {
        if (!alive) return;
        setItems((prev) =>
          cursor.before ? [...prev, ...page.items] : page.items,
        );
        setMore(page.more);
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [event.id, cursor]);
  function next() {
    setLoading(true);
    setFailed(false);
    setCursor({ before: items.at(-1)?.entry_no });
  }
  return (
    <>
      <p className="history-intro">
        新しい順に表示しています。時刻は日本時間です。
      </p>
      <ol className="history-list">
        {items.map((item) => {
          const Icon = icons[item.action] ?? ReceiptText;
          return (
            <li key={item.id}>
              <div className="history-icon">
                <Icon size={17} />
              </div>
              <div className="history-entry">
                <div className="history-by">
                  <b>
                    {item.actor_member_id
                      ? (names.get(item.actor_member_id) ?? "参加者")
                      : "システム"}
                  </b>
                  <time dateTime={item.created_at}>
                    {historyTime(item.created_at)}
                  </time>
                </div>
                <p>{item.summary}</p>
                {item.changes.length > 0 && (
                  <details>
                    <summary>
                      {item.changes.some((c) => c.before !== null)
                        ? "変更前と変更後"
                        : "登録内容"}
                      <ChevronDown size={15} />
                    </summary>
                    <dl>
                      {item.changes.map((change) => (
                        <div key={change.label}>
                          <dt>{change.label}</dt>
                          {change.before !== null && (
                            <dd className="history-before">
                              <span>変更前</span>
                              {change.before}
                            </dd>
                          )}
                          <dd>
                            {change.before !== null && <span>変更後</span>}
                            {change.after ?? "なし"}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {loading ? (
        <Busy />
      ) : failed ? (
        <Problem message="履歴を読み込めませんでした。" retry={next} />
      ) : more ? (
        <button className="secondary history-more" type="button" onClick={next}>
          以前の履歴を表示
          <ChevronDown />
        </button>
      ) : (
        !items.length && <p className="hint">表示できる履歴はありません。</p>
      )}
    </>
  );
}

export function EventHistory({
  event,
  onClose,
}: Pick<EditorProps, "event" | "onClose">) {
  return (
    <LedgerSheet heading="変更履歴" onClose={onClose}>
      <HistoryRows key={event.version} event={event} />
    </LedgerSheet>
  );
}

export function BillDetails({
  bill,
  round,
  onClose,
  stale,
}: Pick<EditorProps, "onClose" | "stale"> & { bill: Bill; round: Round }) {
  const mode = { floor: "切り捨て", nearest: "四捨五入", ceil: "切り上げ" }[
    bill.rounding_mode
  ];
  const recipient = round.people.find((p) => p.id === bill.remainder_member_id);
  return (
    <LedgerSheet heading="会計の明細" onClose={onClose} stale={stale}>
      <div className="round-label">
        <span>{round.name}</span>
        <LockKeyhole size={14} />
        終了済み
      </div>
      <div className="receipt-title">
        <span>{bill.title}</span>
        <b>{yen(bill.total_yen)}</b>
      </div>
      <div className="preview">
        <div className="breakdown caption">
          <span>名前</span>
          <span>立替額</span>
          <span>負担額</span>
        </div>
        {round.people.map((person) => {
          const paid =
            bill.payments.find((p) => p.member_id === person.id)?.yen ?? 0;
          const part = bill.allocations.find((p) => p.member_id === person.id);
          if (!paid && !part?.yen && !part?.weight) return null;
          return (
            <div key={person.id}>
              <div className="breakdown">
                <span>{person.label}</span>
                <span>{yen(paid)}</span>
                <b>{yen(part?.yen ?? 0)}</b>
              </div>
              {part &&
              part.weight !== null &&
              (part.fixed_yen || part.weight !== 1) ? (
                <div className="part-info">
                  {!part.weight && !part.fixed_yen
                    ? "負担対象外"
                    : "固定 " +
                      yen(part.fixed_yen ?? 0) +
                      "・比率 " +
                      part.weight}
                </div>
              ) : null}
            </div>
          );
        })}
        <p className="adjustment">
          {bill.rounding_unit.toLocaleString("ja-JP")}円単位・{mode}
          {recipient && "／端数調整　" + recipient.label}
        </p>
      </div>
    </LedgerSheet>
  );
}
