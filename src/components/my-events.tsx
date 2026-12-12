"use client";
import Link from "next/link";
import {
  Beer,
  ChevronRight,
  ReceiptText,
  UsersRound,
  Smartphone,
  KeyRound,
} from "lucide-react";
import { useEffect, useState } from "react";
import { db, loadEvents, explain } from "@/lib/events";
import type { EventSummary } from "@/lib/event-list";
import { EventList } from "./event-list";
import { Busy, Problem } from "./shell";

function Sample() {
  return (
    <Link className="summary" href="/sample">
      <span className="illustrated sample">
        <Beer />
      </span>
      <div className="summary-name">
        <div className="event-heading">
          <h3>友だちと忘年会</h3>
          <span className="tag">サンプル</span>
        </div>
        <div className="summary-data">
          <div className="meta">
            <UsersRound />
            3人
            <i />
            <ReceiptText />
            会計2件
          </div>
          <strong>¥17,000</strong>
        </div>
      </div>
      <ChevronRight size={19} className="muted" />
    </Link>
  );
}

export function MyEvents() {
  const [events, setEvents] = useState<EventSummary[]>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current: AbortController | undefined;
    let channel: ReturnType<ReturnType<typeof db>["channel"]> | undefined;
    let alive = true;
    async function refresh() {
      if (!alive) return;
      current?.abort();
      current = new AbortController();
      const { signal } = current;
      try {
        const data = await loadEvents(signal);
        if (signal.aborted) return;
        setEvents(data);
        setError("");
        if (data.length && !channel) {
          channel = db()
            .channel("my-events")
            .on(
              "postgres_changes",
              { event: "UPDATE", schema: "public", table: "events" },
              () => void refresh(),
            )
            .subscribe((status) => {
              if (status === "SUBSCRIBED") void refresh();
            });
        }
      } catch (err) {
        if (!signal.aborted) setError(explain(err));
      }
    }
    void refresh();
    window.addEventListener("pageshow", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      alive = false;
      current?.abort();
      if (channel) void db().removeChannel(channel);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [attempt]);

  return (
    <section className="my-events">
      {error ? (
        <Problem message={error} retry={() => setAttempt((n) => n + 1)} />
      ) : !events ? (
        <Busy />
      ) : events.length ? (
        <EventList items={events} />
      ) : (
        <>
          <h2>イベント一覧</h2>
          <Sample />
        </>
      )}
      <p className="storage-note">
        <Smartphone size={16} />
        このブラウザで参加したイベントを表示します。
      </p>
      <details className="recovery-help home-recovery">
        <summary>
          <KeyRound size={16} />
          機種変更した方・復旧したい方
        </summary>
        <p>
          元の招待リンクを開き、「復旧コードで戻る」を選びます。リンクが見つからなければ、ほかの参加者に送ってもらってください。
        </p>
        <p>
          機種変更の前に、各イベントの「復旧コード」から自分のコードを発行し、自分だけで保管してください。
        </p>
      </details>
    </section>
  );
}
