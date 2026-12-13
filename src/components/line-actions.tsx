"use client";

import { useEffect, useRef, useState } from "react";
import { MessageCircle } from "lucide-react";
import { lineReady, shareOnLine } from "@/lib/line/client";
import { miniApp } from "@/lib/line/links";

export function LineStartup() {
  useEffect(() => {
    void lineReady();
  }, []);
  return null;
}

export function OpenInLine() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!miniApp) return;
    let active = true;
    lineReady().then((client) => {
      if (active && !client && !location.search.includes("liff.state"))
        setShow(true);
    });
    return () => {
      active = false;
    };
  }, []);
  if (!show || !miniApp) return null;
  return (
    <a className="line-open text-action" href={miniApp} rel="noreferrer">
      <MessageCircle size={16} />
      LINEで開く
    </a>
  );
}

export function LineShare({
  text,
  label,
  disabled = false,
}: {
  text: () => string;
  label: string;
  disabled?: boolean;
}) {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  async function share() {
    if (disabled || lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    try {
      const state = await shareOnLine(text());
      if (state === "sent") setNotice("LINEで送りました。");
      if (state === "copy")
        setNotice(
          "長いメッセージです。下のコピーボタンでコピーして、LINEに貼り付けてください。",
        );
    } catch {
      setNotice(
        "送信を確認できません。トークを確認し、必要ならコピーして送ってください。",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="line-share"
        onClick={share}
        disabled={busy || disabled}
      >
        <MessageCircle size={19} aria-hidden="true" />
        {busy ? "LINEを開いています…" : label}
      </button>
      {notice && (
        <p role="status" className="hint line-notice">
          {notice}
        </p>
      )}
    </>
  );
}
