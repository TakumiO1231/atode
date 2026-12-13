"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { X, Check, LoaderCircle } from "lucide-react";
import { continuingMembers, nextRoundName } from "@/lib/rounds";
import { explain, type eventActions, type EventDetails } from "@/lib/events";

export type EditorProps = {
  actions: typeof eventActions;
  event: EventDetails;
  onClose: (saved: boolean) => void;
  stale: boolean;
};

export function LedgerSheet({
  heading,
  button,
  onClose,
  children,
  disabled = false,
  stale = false,
  save,
}: {
  heading: string;
  children: ReactNode;
  disabled?: boolean;
  onClose: EditorProps["onClose"];
} & (
  | { button: string; save: () => Promise<void>; stale: boolean }
  | { button?: never; save?: never; stale?: boolean }
)) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="ledger-sheet"
      ref={dialog}
      aria-labelledby="edit-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!lock.current) onClose(false);
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!save || lock.current || disabled || stale) return;
          lock.current = true;
          setSaving(true);
          setError("");
          try {
            await save();
            onClose(true);
          } catch (err) {
            setError(explain(err));
            lock.current = false;
            setSaving(false);
          }
        }}
      >
        <header>
          <h2 id="edit-title">{heading}</h2>
          <button
            type="button"
            aria-label="閉じる"
            disabled={saving}
            onClick={() => onClose(false)}
          >
            <X size={22} />
          </button>
        </header>
        <div className="sheet-body">
          <fieldset disabled={saving}>{children}</fieldset>
        </div>
        {(save || stale) && (
          <footer>
            {stale && !saving ? (
              <p role="alert" className="problem">
                ほかの人が更新しました。閉じて最新の内容を確認してください。
              </p>
            ) : (
              error && (
                <p role="alert" className="problem">
                  {error}
                </p>
              )
            )}
            {save && (
              <button
                type="submit"
                className="primary"
                disabled={disabled || stale || saving}
              >
                {saving ? (
                  <>
                    <LoaderCircle className="spin" />
                    保存中…
                  </>
                ) : (
                  <>
                    <Check />
                    {button}
                  </>
                )}
              </button>
            )}
          </footer>
        )}
      </form>
    </dialog>
  );
}

export function MemberChoices({
  members,
  ids,
  onChange,
}: {
  members: EventDetails["members"];
  ids: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <div className="selection">
      {members.map((m) => (
        <label key={m.id}>
          <input
            type="checkbox"
            checked={ids.includes(m.id)}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? [...ids, m.id]
                  : ids.filter((id) => id !== m.id),
              )
            }
          />
          {m.label}
        </label>
      ))}
    </div>
  );
}

export function RoundForm({ event, onClose, stale, actions }: EditorProps) {
  const defaultName = nextRoundName(event.rounds.length);
  const [title, setTitle] = useState("");
  const [ids, setIds] = useState(() => continuingMembers(event));
  return (
    <LedgerSheet
      heading={defaultName + "のメンバー"}
      button="このメンバーで追加"
      onClose={onClose}
      stale={stale}
      disabled={!ids.length}
      save={() => actions.addRound(event, title.trim() || defaultName, ids)}
    >
      <p className="hint">
        会計はあとで入力できます。帰った人のチェックを外してください。
      </p>
      <div className="field">参加者（{ids.length}人）</div>
      <MemberChoices members={event.members} ids={ids} onChange={setIds} />
      <label className="field">
        会の名前（任意）
        <input
          value={title}
          placeholder={defaultName}
          maxLength={40}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
    </LedgerSheet>
  );
}

export function GroupForm({ event, onClose, stale, actions }: EditorProps) {
  const [names, setNames] = useState<Record<string, string>>(() =>
    Object.fromEntries(event.members.map((m) => [m.id, m.group])),
  );
  return (
    <LedgerSheet
      heading="グループを設定"
      button="設定を保存"
      onClose={onClose}
      stale={stale}
      save={() =>
        actions.setGroups(
          event,
          Object.fromEntries(
            Object.entries(names).map(([k, v]) => [k, v.trim()]),
          ),
        )
      }
    >
      <p className="hint">
        同じグループ名を入れると、会計の詳細設定で固定額や比率をまとめて反映できます。過去の会計は変わりません。
      </p>
      {event.members.map((m) => (
        <label key={m.id} className="person-input">
          {m.label}
          <input
            aria-label={m.label + "のグループ"}
            placeholder="例）先輩"
            maxLength={24}
            value={names[m.id]}
            list="groups"
            onChange={(e) => setNames({ ...names, [m.id]: e.target.value })}
          />
        </label>
      ))}
      <datalist id="groups">
        {[...new Set(Object.values(names))].filter(Boolean).map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>
    </LedgerSheet>
  );
}
