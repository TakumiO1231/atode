"use client";

import { useMemo, useState } from "react";
import { RotateCcw, UserRoundPlus, MailOpen } from "lucide-react";
import { type eventActions, eventDetails } from "@/lib/events";
import {
  sampleEvent,
  demoEvent,
  joinSample,
  saveSampleBill,
  addSampleRound,
  sampleGroups,
} from "@/lib/sample-event";
import { settleBills } from "@/lib/supabase/event-snapshot";
import { EventBoard } from "./event-view";
import { Brand } from "./shell";
import { EventForm } from "./event-form";

export function SampleEvent({
  startAtInvite = false,
}: {
  startAtInvite?: boolean;
}) {
  const [showInvite, setShowInvite] = useState(startAtInvite);
  function initialEvent() {
    const event = sampleEvent();
    // 招待からの体験では、一次会の精算後に合流して二次会を入力できる。
    return startAtInvite
      ? { ...event, title: "大学の忘年会", rounds: event.rounds.slice(0, 1) }
      : demoEvent();
  }
  const [data, setData] = useState(initialEvent);
  const [me, setMe] = useState(data.members[1].id);
  const [notice, setNotice] = useState("");
  const settlement = useMemo(
    () =>
      settleBills(
        data.members,
        data.rounds.flatMap((r) => r.expenses),
      ),
    [data.members, data.rounds],
  );
  const event = eventDetails({ ...data, me, settlement });

  // 会計入力と精算表示は実際のイベントと共通。変更はこのタブのメモリだけに反映する。
  const actions: typeof eventActions = {
    async saveExpense(_, bill) {
      setData(saveSampleBill(data, bill));
      setNotice("");
    },
    async addRound(_, name, ids) {
      setData(addSampleRound(data, name, ids));
      setNotice("");
    },
    async addRoundWithExpense(_, name, ids, bill) {
      setData(addSampleRound(data, name, ids, bill));
      setNotice("");
    },
    async setGroups(_, groups) {
      setData(sampleGroups(data, groups));
    },
    async setEventClosed(_, closed) {
      setData({
        ...data,
        closed_at: closed ? new Date().toISOString() : null,
        version: data.version + 1,
      });
      setNotice("");
    },
  };
  function reset() {
    const fresh = initialEvent();
    setShowInvite(startAtInvite);
    window.scrollTo(0, 0);
    setData(fresh);
    setMe(fresh.members[1].id);
    setNotice("");
  }
  function invite() {
    setShowInvite(true);
    window.scrollTo(0, 0);
  }
  function join(name?: string) {
    const next = joinSample(data, name);
    if (name) {
      setMe(next.members.at(-1)!.id);
      setShowInvite(false);
      window.scrollTo(0, 0);
    }
    setData(next);
    setNotice(
      name
        ? "参加しました。過去の会計の負担は0円です。"
        : next.members.at(-1)!.display_name +
            "が" +
            next.rounds.at(-1)!.name +
            "に参加。次の会計から加わります。",
    );
  }

  if (showInvite) {
    return (
      <div className="sample-invite join-screen">
        <Brand />
        <EventForm invite={{ title: data.title, tryJoin: join }} />
        <div className="trial">
          <div className="trial-heading">
            <h2>お試し用の招待です</h2>
            <button type="button" onClick={() => setShowInvite(false)}>
              戻る
            </button>
          </div>
          <p>入力した名前は保存されません。</p>
        </div>
      </div>
    );
  }
  return (
    <>
      <EventBoard
        key={me}
        event={event}
        actions={actions}
        onTryInvite={invite}
      />
      <section aria-label="お試しモード" className="trial">
        <div className="trial-heading">
          <h2>お試しモード</h2>
          {!data.closed_at && data.members.length < 20 && (
            <button type="button" onClick={invite}>
              <MailOpen size={15} />
              招待画面を試す
            </button>
          )}
          <button type="button" onClick={reset}>
            <RotateCcw size={15} />
            リセット
          </button>
        </div>
        <div className="trial-actions">
          <label>
            <select
              aria-label="表示するメンバー"
              value={me}
              onChange={(e) => setMe(e.target.value)}
            >
              {event.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.display_name}
                  {event.members.some(
                    (p) => m.id !== p.id && p.display_name === m.display_name,
                  ) && "（" + m.seat + "）"}
                  の画面
                </option>
              ))}
            </select>
          </label>
          {!data.closed_at && (
            <button
              type="button"
              disabled={data.members.length >= 20}
              onClick={() => join()}
            >
              <UserRoundPlus size={17} />
              {data.members.length >= 20 ? "20人参加中" : "1人追加"}
            </button>
          )}
        </div>
        <p role="status">
          {notice || "名前で視点を変更。再読み込みでリセット。"}
        </p>
      </section>
    </>
  );
}
