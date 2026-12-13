"use client";

import { useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowRightLeft,
  ArrowUpRight,
  Check,
  CircleCheck,
  Copy,
} from "lucide-react";
import { LineShare } from "./line-actions";
import type { TransferPlan } from "@/lib/calculation/transfers";

type Person = { id: string; display_name: string; seat: number };
type Props = {
  title: string;
  closed?: boolean;
  showEveryone?: boolean;
  allowLine?: boolean;
  me: string;
  people: Person[];
  settlement: TransferPlan & { net: Record<string, number> };
};
const yen = (v: number) => "¥" + Math.abs(v).toLocaleString("ja-JP");
const approximate = "送金回数を簡略化した結果です";

function CopyPlan({ text }: { text: string }) {
  const [state, setState] = useState<"ready" | "done" | "manual">("ready");
  useEffect(() => {
    if (state !== "done") return;
    const timer = setTimeout(() => setState("ready"), 2500);
    return () => clearTimeout(timer);
  }, [state]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("done");
    } catch {
      setState("manual");
    }
  }
  return (
    <>
      <button
        className="text-action copy-plan"
        type="button"
        aria-live="polite"
        onClick={copy}
      >
        {state === "done" ? (
          <>
            <Check size={16} />
            コピーしました
          </>
        ) : (
          <>
            <Copy size={16} />
            全員分をコピー
          </>
        )}
      </button>
      {state === "manual" && (
        <label className="hint">
          下の内容を選んでコピーしてください。
          <textarea
            readOnly
            rows={5}
            value={text}
            onFocus={(e) => e.target.select()}
          />
        </label>
      )}
    </>
  );
}

export function Settlement({
  title,
  me,
  people,
  settlement,
  closed,
  showEveryone = false,
  allowLine = false,
}: Props) {
  const [all, setAll] = useState(showEveryone);
  const { net, transfers, optimal } = settlement;
  const mine = transfers.filter((t) => t.from === me || t.to === me);
  const own = net[me] ?? 0;
  const names = new Map(
    people.map((m) => [
      m.id,
      m.display_name +
        (people.some((p) => p.id !== m.id && p.display_name === m.display_name)
          ? "（" + m.seat + "）"
          : ""),
    ]),
  );
  const count = transfers.length;
  const copyText = [
    "【" +
      title +
      "】精算結果" +
      (closed === undefined ? "" : closed ? "（終了時点）" : "（暫定）"),
    ...transfers.map(
      (t) => names.get(t.from) + " → " + names.get(t.to) + "　" + yen(t.yen),
    ),
    ...(optimal ? [] : [approximate + "。金額は変わりません。"]),
  ].join("\n");
  return (
    <section className="panel section settlement">
      <h2>
        <ArrowRightLeft />
        送金の内訳
        {count > 0 && (
          <small>
            全体で{optimal ? "最少" : ""}
            {count}回
          </small>
        )}
      </h2>
      {!count ? (
        <p className="no-transfers">
          <CircleCheck size={20} />
          全員の精算額が0円です。送金は不要です。
        </p>
      ) : (
        <>
          {!optimal && (
            <p role="status" className="approximate">
              {approximate}
              。金額は正確ですが、送金回数をさらに減らせる可能性があります。
            </p>
          )}
          <div
            className="transfer-switch"
            role="group"
            aria-label="送金の表示範囲"
          >
            <button
              type="button"
              onClick={() => setAll(false)}
              aria-pressed={!all}
            >
              自分の分
            </button>
            <button
              type="button"
              onClick={() => setAll(true)}
              aria-pressed={all}
            >
              全員分
            </button>
          </div>
          {all ? (
            <div>
              <ul className="transfer-rows">
                {transfers.map((t) => (
                  <li key={t.from + ":" + t.to}>
                    <div className="transfer-names">
                      <span>{names.get(t.from)}</span>
                      <span className="sr-only">から</span>
                      <ArrowRight aria-hidden="true" size={17} />
                      <span>{names.get(t.to)}</span>
                      <span className="sr-only">へ</span>
                    </div>
                    <strong>{yen(t.yen)}</strong>
                  </li>
                ))}
              </ul>
              {allowLine && (
                <LineShare label="LINEで精算結果を送る" text={() => copyText} />
              )}
              <CopyPlan text={copyText} />
            </div>
          ) : !mine.length ? (
            <p className="no-transfers">
              <CircleCheck size={20} />
              あなたの送金・受け取りはありません。
            </p>
          ) : (
            <div>
              <div className="transfer-own">
                <span>{own > 0 ? "あなたの受け取り" : "あなたの支払い"}</span>
                <strong>{yen(own)}</strong>
              </div>
              <ul className="transfer-rows">
                {mine.map((t) => (
                  <li key={t.from + ":" + t.to}>
                    <div className="transfer-person">
                      {own > 0 ? (
                        <ArrowDownLeft size={19} />
                      ) : (
                        <ArrowUpRight size={19} />
                      )}
                      <span>
                        {names.get(t.from === me ? t.to : t.from)}
                        <small>{own > 0 ? "から受け取り" : "へ支払い"}</small>
                      </span>
                    </div>
                    <strong>{yen(t.yen)}</strong>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
