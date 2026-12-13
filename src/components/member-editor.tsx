"use client";

import { useState } from "react";
import {
  addPendingMembers,
  releaseMember,
  type EventDetails,
} from "@/lib/events";
import { LedgerSheet, type EditorProps } from "./ledger-sheet";

type Props = Omit<EditorProps, "actions"> & {
  disabled: boolean;
  release?: EventDetails["members"][number];
};

export function MemberEditor({ event, release, disabled, ...sheet }: Props) {
  const [input, setInput] = useState("");
  if (release) {
    return (
      <LedgerSheet
        {...sheet}
        heading="未参加に戻しますか？"
        button="参加を解除する"
        disabled={disabled}
        save={() => releaseMember(event, release.id)}
      >
        <div className="status-summary">
          <strong>{release.label}</strong>
        </div>
        <p className="status-message">
          今の参加者のアクセスと復旧コードを無効にします。名前と会計の記録は残ります。
        </p>
        <p className="hint">
          招待を受付中は、リンクを開いた人がこの名前を選び直せます。
        </p>
        <button
          type="button"
          className="cancel-status text-action"
          onClick={() => sheet.onClose(false)}
        >
          キャンセル
        </button>
      </LedgerSheet>
    );
  }

  const names = input
    .split(/[\r\n、,，]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const room = 20 - event.members.length;
  const invalid =
    names.length > room
      ? "あと" + room + "人まで追加できます。"
      : names.some((name) => name.length > 24)
        ? "ニックネームは1人24文字以内にしてください。"
        : "";
  const known = new Set(event.members.map((member) => member.display_name));
  const duplicate = names.some(
    (name, i) => known.has(name) || names.indexOf(name) !== i,
  );
  return (
    <LedgerSheet
      {...sheet}
      heading="メンバーを追加"
      button={names.length ? names.length + "人を追加する" : "追加する"}
      disabled={disabled || !names.length || !!invalid}
      save={() => addPendingMembers(event, names)}
    >
      <label className="field">
        ニックネーム
        <textarea
          className="member-names"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={4}
          placeholder={"けんた\nゆうき\nしょう"}
          aria-describedby="names-hint"
        />
      </label>
      <p id="names-hint" className="hint">
        改行か「、」で複数人をまとめて追加できます。
      </p>
      {invalid ? (
        <p role="alert" className="problem">
          {invalid}
        </p>
      ) : (
        duplicate && (
          <p role="status" className="hint">
            同じ名前があります。別の人として追加し、番号で区別します。
          </p>
        )
      )}
      <p className="hint">
        追加した人はすぐに割り勘に含められます。招待リンクを開いた人は、未参加の名前を選んで会計を引き継げます。
      </p>
    </LedgerSheet>
  );
}
