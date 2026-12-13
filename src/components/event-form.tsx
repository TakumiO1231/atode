"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  LoaderCircle,
  UserRoundPlus,
  CalendarPlus,
} from "lucide-react";
import { createEvent, joinEvent, explain } from "@/lib/events";
import { Problem } from "./shell";

export function EventForm({
  invite,
}: {
  invite?: { title: string } & (
    { code: string } | { tryJoin: (name: string) => void }
  );
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const pending = useRef<{ title: string; name: string; id: string } | null>(
    null,
  );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (lock.current) return;
    const fields = new FormData(e.currentTarget);
    const name = String(fields.get("name") ?? "").trim();
    const title = invite?.title ?? String(fields.get("title") ?? "").trim();
    if (!title || !name) {
      setError(
        !title
          ? "イベント名を入力してください。"
          : "あなたの名前を入力してください。",
      );
      return;
    }
    if (invite && "tryJoin" in invite) {
      invite.tryJoin(name);
      return;
    }
    lock.current = true;
    setSaving(true);
    setError("");
    try {
      let id;
      if (invite) id = await joinEvent(invite.code, name);
      else {
        if (pending.current?.title !== title || pending.current.name !== name) {
          pending.current = { title, name, id: crypto.randomUUID() };
        }
        id = await createEvent(pending.current.id, title, name);
      }
      router.replace("/events/" + id);
    } catch (err) {
      setError(explain(err));
      setSaving(false);
      lock.current = false;
    }
  }
  return (
    <form className="panel event-form" onSubmit={submit}>
      <div className="form-symbol">
        {invite ? <UserRoundPlus /> : <CalendarPlus />}
      </div>
      <h1>{invite ? "イベントに参加" : "イベントを作る"}</h1>
      {invite ? (
        <>
          <p className="invite-title">{invite.title}</p>
          <p className="hint">
            参加すると、このイベントの会計を最初から閲覧・編集できます。ほかのイベントは共有されません。
          </p>
        </>
      ) : (
        <label>
          イベント名
          <input
            name="title"
            type="text"
            placeholder="例）友だちと忘年会"
            required
            maxLength={60}
            disabled={saving}
            autoComplete="off"
          />
        </label>
      )}
      <label>
        あなたの名前
        <input
          name="name"
          type="text"
          placeholder="例）たくみ"
          required
          maxLength={24}
          disabled={saving}
          autoComplete="nickname"
        />
        <small>
          {invite
            ? "ニックネームでOK。次の会計から割り勘に加わります。"
            : "参加者に表示される名前です。ニックネームでもOK。"}
        </small>
      </label>
      {error && <Problem message={error} />}
      <button className="primary" disabled={saving}>
        {saving ? (
          <>
            <LoaderCircle className="spin" size={20} />
            {invite ? "参加中…" : "作成中…"}
          </>
        ) : (
          <>
            {invite ? "参加する" : "作成する"}
            <ArrowRight size={20} />
          </>
        )}
      </button>
    </form>
  );
}
