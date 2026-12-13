"use client";
import Link from "next/link";
import {
  Beer,
  ChevronRight,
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
    <Link className="summary" href="/sample" prefetch={false}>
      <span className="illustrated sample">
        <Beer />
      </span>
      <div className="summary-name">
        <div className="event-heading">
          <h3>大学の忘年会</h3>
          <span className="tag">サンプル</span>
        </div>
        <div className="summary-data">
          <div className="meta">
            <UsersRound />
            4人の画面を切り替えて試す
          </div>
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
    let last: Awaited<ReturnType<typeof loadEvents>> | undefined;
    let wakeup: number | undefined;
    let alive = true;
    async function refresh(checkFirst = false) {
      if (!alive) return;
      window.clearTimeout(wakeup);
      current?.abort();
      current = new AbortController();
      const { signal } = current;
      try {
        const loaded = await loadEvents(signal, checkFirst ? last : undefined);
        if (signal.aborted) return;
        last = loaded;
        const data = loaded.data;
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
              if (status === "SUBSCRIBED") void refresh(true);
            });
        }
      } catch (err) {
        if (!signal.aborted) setError(explain(err));
      }
    }
    void refresh();
    const onFocus = () => {
      window.clearTimeout(wakeup);
      wakeup = window.setTimeout(() => void refresh(true), 40);
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) onFocus();
    };
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    return () => {
      alive = false;
      window.clearTimeout(wakeup);
      current?.abort();
      if (channel) void db().removeChannel(channel);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
    };
  }, [attempt]);

  return (
    <section className="my-events">
      {error ? (
        <Problem message={error} retry={() => setAttempt((n) => n + 1)} />
      ) : !events ? (
        <Busy />
      ) : events.length ? (
        <>
          <EventList items={events} />
          <Link className="trial-link" href="/sample" prefetch={false}>
            <UsersRound size={17} /> 4人の会計で試す <ChevronRight size={16} />
          </Link>
        </>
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
