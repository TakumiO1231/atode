"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, LoaderCircle, CalendarPlus } from "lucide-react";
import { lineNickname } from "@/lib/line/client";
import { createEvent, joinEvent, explain } from "@/lib/events";
import { Mascots } from "./mascots";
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
  const nameField = useRef<HTMLInputElement>(null);
  const touched = useRef(false);
  const [nameState, setNameState] = useState<
    "auto" | "offer" | "ask" | "filled" | "manual" | "failed"
  >("auto");
  const sample = !!invite && "tryJoin" in invite;
  useEffect(() => {
    if (sample || (nameState !== "auto" && nameState !== "ask")) return;
    const controller = new AbortController();
    const ask = nameState === "ask";
    lineNickname(controller.signal, ask)
      .catch(() => "")
      .then((name) => {
        const field = nameField.current;
        if (
          !controller.signal.aborted &&
          field &&
          !field.value &&
          !touched.current &&
          !lock.current
        ) {
          if (name === null) setNameState("offer");
          else if (name) {
            field.value = name;
            setNameState("filled");
          } else if (ask) setNameState("failed");
        }
      });
    return () => controller.abort();
  }, [sample, nameState]);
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
          : "ニックネームを入力してください。",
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
    <form
      className={invite ? "event-form invitation" : "panel event-form"}
      onSubmit={submit}
    >
      {invite ? (
        <>
          <Mascots />
          <h1>{invite.title}</h1>
          <p className="invited">に招待されています</p>
        </>
      ) : (
        <>
          <div className="form-symbol">
            <CalendarPlus />
          </div>
          <h1>イベントを作る</h1>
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
        </>
      )}
      <label>
        ニックネーム
        <input
          ref={nameField}
          onChange={() => {
            touched.current = true;
            setNameState("manual");
          }}
          name="name"
          type="text"
          placeholder="例）たくみ"
          aria-label="ニックネーム"
          required
          maxLength={24}
          disabled={saving}
          autoComplete="nickname"
        />
        {nameState === "filled" ? (
          <small role="status">
            LINEの表示名を入力しました。参加者に見せる名前に変更できます。
          </small>
        ) : nameState === "failed" ? (
          <small role="status">
            表示名を取得できませんでした。ニックネームを入力してください。
          </small>
        ) : (
          !invite && <small>参加者に表示されます。</small>
        )}
      </label>
      {(nameState === "offer" || nameState === "ask") && (
        <button
          className="text-action line-name"
          type="button"
          disabled={saving || nameState === "ask"}
          onClick={() => setNameState("ask")}
        >
          {nameState === "ask" ? "表示名を確認中…" : "LINEの表示名を使う"}
        </button>
      )}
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
      {invite && (
        <p className="hint">
          このイベントの会計だけを参加者全員で共有・編集できます。参加前の会計での負担は0円です。
        </p>
      )}
    </form>
  );
}
