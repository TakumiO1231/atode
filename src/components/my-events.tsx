"use client";
import Link from "next/link";
import {
  Beer,
  ChevronRight,
  ReceiptText,
  UsersRound,
  CalendarDays,
  Smartphone,
} from "lucide-react";
import { useEffect, useState } from "react";
import { loadEvents, explain, type EventSummary } from "@/lib/events";
import { Problem } from "./shell";

function Summary({ item }: { item: EventSummary }) {
  const sample = item.id === "sample";
  return (
    <Link className="summary" href={sample ? "/sample" : "/events/" + item.id}>
      <span className={sample ? "illustrated sample" : "illustrated"}>
        {sample ? <Beer /> : <CalendarDays />}
      </span>
      <div className="summary-name">
        <div className="event-heading">
          <h3>{item.title}</h3>
          {sample ? (
            <span className="tag">サンプル</span>
          ) : (
            item.closed && <span className="tag">終了</span>
          )}
        </div>
        <div className="summary-data">
          <div className="meta">
            <UsersRound />
            {item.count}人<i />
            <ReceiptText />
            会計{item.bills}件
          </div>
          <strong>¥{item.total.toLocaleString("ja-JP")}</strong>
        </div>
      </div>
      <ChevronRight size={19} className="muted" />
    </Link>
  );
}

export function MyEvents() {
  const [events, setEvents] = useState<EventSummary[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    let seq = 0;
    function refresh() {
      const request = ++seq;
      loadEvents()
        .then((data) => {
          if (request === seq) {
            setEvents(data);
            setError("");
          }
        })
        .catch((err) => {
          if (request === seq) setError(explain(err));
        });
    }
    refresh();
    window.addEventListener("pageshow", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      seq++;
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return (
    <section className="my-events">
      <h2>イベント一覧</h2>
      {error && <Problem message={error} retry={() => location.reload()} />}
      {events?.map((event) => (
        <Summary item={event} key={event.id} />
      ))}
      {!events?.length && (
        <Summary
          item={{
            id: "sample",
            title: "友だちと忘年会",
            count: 3,
            bills: 2,
            total: 17000,
            closed: false,
          }}
        />
      )}
      <p className="storage-note">
        <Smartphone size={16} />
        このブラウザで参加したイベントを表示します。
      </p>
    </section>
  );
}
