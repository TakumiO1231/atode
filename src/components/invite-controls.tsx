"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Link2Off,
  RefreshCw,
  Settings2,
  Share2,
} from "lucide-react";
import { changeInvite, type EventDetails } from "@/lib/events";
import { invitationText, miniApp } from "@/lib/line/links";
import { LineShare } from "./line-actions";
import { LedgerSheet } from "./ledger-sheet";

export function InviteActions({
  event,
  disabled,
  manage,
}: {
  event: EventDetails;
  disabled: boolean;
  manage: (pause: boolean) => void;
}) {
  // 表示だけを切り替える。操作の権限と更新前の版はDBでも確認する。
  const organizer = event.creator[0]?.actor_member_id === event.me;
  const paused = event.invite_paused;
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
          text: paused
            ? "「" +
              event.title +
              "」の復旧用リンクです。自分の復旧コードを入力してください。"
            : event.closed_at
              ? "「" + event.title + "」の精算結果を確認してください。"
              : "「" + event.title + "」の割り勘に参加しよう！",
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
    <section className="invite-panel" aria-label="リンクの共有">
      {paused && (
        <div className="invite-stopped" role="status">
          <Link2Off size={18} /> 新規参加を停止中
        </div>
      )}
      {!paused && !event.closed_at && (
        <LineShare
          label="LINEで招待"
          disabled={disabled}
          text={() =>
            invitationText(
              event.title,
              event.invite_code,
              location.origin,
              miniApp,
            )
          }
        />
      )}
      <div className="invite-actions">
        <button
          type="button"
          className={paused ? "secondary" : "primary"}
          disabled={disabled}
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
              {paused
                ? "復旧用リンクをコピー"
                : event.closed_at
                  ? "参加者用リンクをコピー"
                  : "招待リンクをコピー"}
            </>
          )}
        </button>
        {!paused && (
          <button
            type="button"
            className="secondary"
            disabled={disabled}
            onClick={() => invite(true)}
          >
            <Share2 />
            共有
          </button>
        )}
      </div>
      {!disabled && fallback && (
        <label className="copy-fallback">
          このリンクをコピーして送ってください
          <input readOnly value={fallback} onFocus={(e) => e.target.select()} />
        </label>
      )}
      <p className="hint">
        {paused
          ? "以前のリンクは無効です。復旧用リンクは参加済みの人だけに送り、復旧コードは本人が入力してください。"
          : event.closed_at
            ? "参加者が閲覧・復旧できるリンクです。イベントを再開すると新規参加もできます。"
            : "リンクを受け取った人は参加後にすべての会計を閲覧・編集できます。参加する人だけに送ってください。"}
      </p>
      {organizer &&
        (paused ? (
          <button
            type="button"
            className="text-action"
            disabled={disabled}
            onClick={() => manage(false)}
          >
            <RefreshCw size={16} /> 新しいリンクで招待を再開
          </button>
        ) : (
          <details className="invite-manage">
            <summary className="text-action">
              <Settings2 size={16} />
              招待リンクを管理
            </summary>
            <div>
              <button
                className="text-action"
                disabled={disabled}
                type="button"
                onClick={() => manage(false)}
              >
                <RefreshCw size={16} />
                リンクを再発行
              </button>
              <button
                className="text-action"
                disabled={disabled}
                type="button"
                onClick={() => manage(true)}
              >
                <Link2Off size={16} />
                招待を停止
              </button>
            </div>
          </details>
        ))}
    </section>
  );
}

export function InviteConfirmation({
  event,
  pause,
  ...props
}: {
  event: EventDetails;
  pause: boolean;
  stale: boolean;
  disabled: boolean;
  onSaveError: () => void;
  onClose: (saved: boolean) => void;
}) {
  const resume = event.invite_paused;
  return (
    <LedgerSheet
      {...props}
      heading={
        pause
          ? "招待を停止しますか？"
          : resume
            ? "招待を再開しますか？"
            : "リンクを再発行しますか？"
      }
      button={
        pause
          ? "招待を停止する"
          : resume
            ? "新しいリンクを発行する"
            : "再発行する"
      }
      save={() => changeInvite(event, pause)}
    >
      <div className="status-summary">
        <strong>{event.title}</strong>
      </div>
      <p className="status-message">
        {pause
          ? "今の招待リンクを無効にして、新しい人の参加を止めます。参加済みの人は復旧用リンクと自分のコードで戻れます。"
          : resume
            ? "復旧用リンクを無効にし、新しい招待リンクを発行します。以前のリンクは使えません。"
            : "今の招待リンクはすぐに使えなくなります。発行後に新しいリンクをコピーして、必要な人に送ってください。"}
      </p>
      <p className="hint">
        参加済みの人の権限と会計は変わりません。
        {!pause &&
          event.closed_at &&
          "イベントを再開するまで新しい人は参加できません。"}
      </p>
      <button
        className="cancel-status text-action"
        type="button"
        onClick={() => props.onClose(false)}
      >
        キャンセル
      </button>
    </LedgerSheet>
  );
}
