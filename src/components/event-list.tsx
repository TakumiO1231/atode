"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  ListFilter,
  ReceiptText,
  Search,
  SearchX,
  UsersRound,
  X,
} from "lucide-react";
import {
  eventList,
  personalAmount,
  type EventSummary,
  type EventListOptions,
} from "@/lib/event-list";
import { historyTime } from "@/lib/history";

const pageSize = 10;
const initial = {
  filter: "all",
  query: "",
  oldestFirst: false,
  limit: pageSize,
} satisfies EventListOptions & { limit: number };
type View = EventListOptions & { limit: number };
// 一覧から詳細に移動したときだけ、同じタブのメモリに表示条件を残す。URLや端末には保存しない。
let lastView: View = initial;
const filters = [
  ["all", "すべて"],
  ["active", "進行中"],
  ["closed", "終了済み"],
] as const;
const yen = (value: number) => "¥" + Math.abs(value).toLocaleString("ja-JP");

function Summary({ item, onOpen }: { item: EventSummary; onOpen: () => void }) {
  const { kind, label } = personalAmount(item);
  return (
    <Link
      className="summary event-row"
      href={"/events/" + item.id}
      onClick={onOpen}
      prefetch={false}
    >
      <div className="row-body">
        <div className="row-top">
          <span className={item.closed ? "tag" : "tag ongoing"}>
            {item.closed ? "終了" : "進行中"}
          </span>
          <time dateTime={item.activity_at}>
            <CalendarDays size={14} />
            {historyTime(item.activity_at)}
            {!item.closed && " 更新"}
          </time>
        </div>
        <h3>{item.title}</h3>
        <div className="meta">
          <UsersRound />
          {item.member_count}人<i />
          <ReceiptText />
          会計{item.bill_count}件<i />
          <span>合計 {yen(item.total_yen)}</span>
        </div>
      </div>
      <div className={"personal-total " + kind}>
        <span>
          {kind === "credit" ? (
            <ArrowDownLeft size={16} />
          ) : kind === "debit" ? (
            <ArrowUpRight size={16} />
          ) : kind === "even" ? (
            <Check size={16} />
          ) : null}
          {item.my_net_yen !== 0 && "自分の"}
          {label}
        </span>
        {item.my_net_yen !== 0 && <b>{yen(item.my_net_yen)}</b>}
      </div>
      <ChevronRight size={19} className="muted row-chevron" />
    </Link>
  );
}

export function EventList({ items }: { items: EventSummary[] }) {
  const [view, setView] = useState<View>(() => lastView);
  const { counts, sorted } = eventList(items, view);
  const visible = sorted.slice(0, view.limit);
  const remaining = sorted.length - visible.length;
  function change(options: Partial<EventListOptions>) {
    setView((prev) => ({ ...prev, ...options, limit: pageSize }));
    lastView = initial;
  }
  return (
    <>
      <div className="list-heading">
        <h2>イベント一覧</h2>
        <label className="sort-events">
          <ListFilter size={16} />
          <select
            aria-label="イベントの並び順"
            value={view.oldestFirst ? "old" : "new"}
            onChange={(e) => change({ oldestFirst: e.target.value === "old" })}
          >
            <option value="new">新しい順</option>
            <option value="old">古い順</option>
          </select>
          <ChevronDown size={15} />
        </label>
      </div>
      <div className="list-controls">
        <div role="group" aria-label="イベントの状態" className="event-filters">
          {filters.map(([id, name]) => (
            <button
              key={id}
              type="button"
              aria-pressed={view.filter === id}
              onClick={() => change({ filter: id })}
            >
              {name}
              <span>{counts[id]}</span>
            </button>
          ))}
        </div>
        <div className="event-search">
          <Search size={18} />
          <input
            type="search"
            aria-label="イベント名で検索"
            placeholder="イベント名で検索"
            value={view.query}
            autoComplete="off"
            maxLength={120}
            onChange={(e) => change({ query: e.target.value })}
          />
          {view.query && (
            <button
              type="button"
              aria-label="検索をクリア"
              onClick={() => change({ query: "" })}
            >
              <X size={18} />
            </button>
          )}
        </div>
      </div>
      <p role="status" className="sr-only">
        {sorted.length}件中{visible.length}件を表示
      </p>
      {visible.map((item) => (
        <Summary
          key={item.id}
          item={item}
          onOpen={() => {
            lastView = view;
          }}
        />
      ))}
      {!visible.length && (
        <div className="no-matches">
          <SearchX size={26} />
          <p>
            {view.query.trim()
              ? "条件に合うイベントがありません。"
              : view.filter === "closed"
                ? "終了したイベントはまだありません。"
                : "進行中のイベントはありません。"}
          </p>
          <button
            type="button"
            onClick={() => change({ query: "", filter: "all" })}
          >
            すべてのイベントを表示
          </button>
        </div>
      )}
      {remaining > 0 && (
        <button
          type="button"
          className="secondary show-more"
          onClick={() => setView({ ...view, limit: view.limit + pageSize })}
        >
          さらに{Math.min(pageSize, remaining)}件を表示{" "}
          <span>（残り{remaining}件）</span>
          <ChevronDown size={16} />
        </button>
      )}
      <p className="list-note">
        進行中は最終更新日時、終了済みは終了日時を日本時間で表示しています。
      </p>
    </>
  );
}
