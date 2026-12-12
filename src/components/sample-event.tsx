"use client";

import { useMemo, useState } from "react";
import { RotateCcw, UserRoundPlus } from "lucide-react";
import { type eventActions, eventDetails } from "@/lib/events";
import {
  sampleEvent,
  joinSample,
  saveSampleBill,
  sampleGroups,
} from "@/lib/sample-event";
import { settleBills } from "@/lib/supabase/event-snapshot";
import { EventBoard } from "./event-view";

export function SampleEvent() {
  const [data, setData] = useState(sampleEvent);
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
      const position = data.rounds.length + 1;
      const next = {
        id: "round-" + position,
        position,
        name,
        round_members: ids.map((member_id) => ({ member_id })),
        expenses: [],
      };
      setData({
        ...data,
        version: data.version + 1,
        rounds: [...data.rounds, next],
      });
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
    const fresh = sampleEvent();
    setData(fresh);
    setMe(fresh.members[1].id);
    setNotice("");
  }
  function join() {
    const next = joinSample(data);
    setData(next);
    setNotice(
      next.members.at(-1)!.display_name +
        "が" +
        next.rounds.at(-1)!.name +
        "に参加。次の会計から加わります。",
    );
  }

  return (
    <>
      <section aria-label="お試しモード" className="trial">
        <div className="trial-heading">
          <h2>お試しモード</h2>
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
              {data.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.display_name}の画面
                </option>
              ))}
            </select>
          </label>
          {!data.closed_at && (
            <button
              type="button"
              disabled={data.members.length >= 20}
              onClick={join}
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
      <EventBoard key={me} event={event} actions={actions} />
    </>
  );
}
