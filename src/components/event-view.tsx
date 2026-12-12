"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  ReceiptText,
  Share2,
  UsersRound,
  RefreshCw,
} from "lucide-react";
import { db, explain, loadEvent, type EventDetails } from "@/lib/events";
import { Busy, Problem } from "./shell";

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
          text: "「" + event.title + "」の割り勘に参加しよう！",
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
              招待リンクをコピー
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
        リンクを知っている人が参加できます。参加者だけに送ってください。
      </p>
    </>
  );
}

export function EventView({ id }: { id: string }) {
  const [event, setEvent] = useState<EventDetails>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    let sequence = 0;
    let channel: ReturnType<ReturnType<typeof db>["channel"]> | undefined;
    async function refresh() {
      const request = ++sequence;
      try {
        const latest = await loadEvent(id);
        if (!alive || request !== sequence) return;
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
              () => void refresh(),
            )
            .subscribe((status) => {
              if (status === "SUBSCRIBED" && alive) void refresh();
            });
        }
      } catch (err) {
        if (alive && request === sequence) {
          setEvent(undefined);
          setError(explain(err));
        }
      }
    }
    const onFocus = () => void refresh();
    void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      window.removeEventListener("focus", onFocus);
      if (channel) void db().removeChannel(channel);
    };
  }, [id, attempt]);
  const retry = () => setAttempt((n) => n + 1);
  if (error) return <Problem message={error} retry={retry} />;
  if (!event) return <Busy />;
  const bills = event.rounds.flatMap((round) => round.expenses);
  const sum = bills.reduce((value, expense) => value + expense.total_yen, 0);
  return (
    <>
      <section className="event-info">
        <div className="flex justify-between items-center gap-3">
          <h1>{event.title}</h1>
          <button
            className="reload"
            aria-label="最新の情報に更新"
            onClick={retry}
          >
            <RefreshCw size={18} />
          </button>
        </div>
        <p>
          {event.closed_at ? "終了済み" : event.members.length + "人が参加中"}
          　·　会計 {bills.length}件
        </p>
        <div className="amount">
          <span>会計合計</span>¥{sum.toLocaleString("ja-JP")}
        </div>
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
              {m.display_name}
            </li>
          ))}
        </ul>
        {!event.closed_at && <InviteButtons event={event} />}
      </section>
      <section className="panel section">
        <h2>
          <ReceiptText />
          会計一覧
        </h2>
        {event.rounds.map((round) => (
          <div key={round.id} className="round">
            <h3>{round.name}</h3>
            {round.expenses.length === 0 ? (
              <p className="hint">
                会計はまだありません。入力機能は開発中です。
              </p>
            ) : (
              round.expenses.map((bill) => (
                <div className="line" key={bill.id}>
                  {bill.title}
                  <b>¥{bill.total_yen.toLocaleString("ja-JP")}</b>
                </div>
              ))
            )}
          </div>
        ))}
      </section>
    </>
  );
}
