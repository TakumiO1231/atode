"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ChevronRight,
  Plus,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";
import {
  type checkInvite,
  claimMember,
  EventError,
  explain,
  issueRecoveryCode,
  myRecoveryGeneration,
  recoverMember,
} from "@/lib/events";
import { LedgerSheet } from "./ledger-sheet";
import { Busy, Problem } from "./shell";
import { EventForm } from "./event-form";

// 画面を離れたら、戻ったときに背後の人からコードが見えないようにする。
function useVisibility() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    function hide() {
      if (document.hidden) setVisible(false);
    }
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  return [visible, setVisible] as const;
}

function SavedCode({ code }: { code: string }) {
  const [visible, setVisible] = useVisibility();
  const [copied, setCopied] = useState<"none" | "done" | "manual">("none");
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied("done");
    } catch {
      setVisible(true);
      setCopied("manual");
    }
  }
  return (
    <div className="saved-code">
      <p className="private-label">
        <KeyRound size={17} />
        本人専用・共有しないでください
      </p>
      <div className="code-box">
        {visible ? (
          <code>{code}</code>
        ) : (
          <span className="masked">•••••　•••••　•••••</span>
        )}
        <button
          type="button"
          className="text-action"
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
          {visible ? "隠す" : "コードを表示"}
        </button>
      </div>
      <button
        type="button"
        className="secondary copy-code"
        onClick={copy}
        aria-live="polite"
      >
        {copied === "done" ? (
          <>
            <Check />
            コピーしました
          </>
        ) : (
          <>
            <Copy />
            復旧コードをコピー
          </>
        )}
      </button>
      {copied === "manual" && (
        <p role="status" className="hint">
          コードを表示して、文字を選択してコピーしてください。
        </p>
      )}
      <p className="hint">
        この画面を閉じると再表示できません。招待リンクとは別に、パスワード管理アプリなどに保存してください。
      </p>
    </div>
  );
}

export function RecoverySheet({
  id,
  onDismiss,
}: {
  id: string;
  onDismiss: () => void;
}) {
  const [generation, setGeneration] = useState<number>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [code, setCode] = useState("");
  useEffect(() => {
    let alive = true;
    myRecoveryGeneration(id).then(
      (value) => {
        if (alive) setGeneration(value);
      },
      () => {
        if (alive) setFailed(true);
      },
    );
    return () => {
      alive = false;
    };
  }, [id, attempt]);

  if (generation === undefined) {
    return (
      <LedgerSheet heading="自分の復旧コード" onClose={onDismiss}>
        {failed ? (
          <Problem
            message="発行状況を確認できませんでした。"
            retry={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          />
        ) : (
          <Busy />
        )}
      </LedgerSheet>
    );
  }
  if (code) {
    return (
      <LedgerSheet
        key="result"
        heading="復旧コードを発行しました"
        onClose={onDismiss}
      >
        <SavedCode code={code} />
        <button
          className="primary finish-recovery"
          type="button"
          onClick={onDismiss}
        >
          イベントに戻る
        </button>
      </LedgerSheet>
    );
  }
  return (
    <LedgerSheet
      key="issue"
      heading="自分の復旧コード"
      button={generation ? "復旧コードを再発行" : "復旧コードを発行"}
      stale={false}
      onClose={(saved) => {
        if (!saved) onDismiss();
      }}
      save={async () => {
        setCode(await issueRecoveryCode(id, generation));
      }}
    >
      <p className="private-label">
        <ShieldCheck size={18} />
        {generation ? "発行済み" : "このイベントの自分専用です"}
      </p>
      <p className="status-message">
        機種変更やブラウザのデータ削除に備えて、今のうちに保存しておきましょう。
      </p>
      <ol className="recovery-steps">
        <li>
          新しいブラウザで最新の招待リンクを開きます。招待停止中は復旧用リンクを使います。
        </li>
        <li>
          「復旧コードで戻る」を選び、コードを入力します。参加者の名前や会計はそのまま引き継げます。
        </li>
      </ol>
      {generation > 0 && (
        <p className="recovery-caution">
          再発行すると、今のコードは使えなくなります。
        </p>
      )}
      <p className="hint">
        コードは発行時にだけ表示できます。ほかの人に送らないでください。
      </p>
    </LedgerSheet>
  );
}

type Invite = Awaited<ReturnType<typeof checkInvite>>;

function Restore({ invite, cancel }: { invite: Invite; cancel: () => void }) {
  const router = useRouter();
  const [visible, setVisible] = useVisibility();
  const [restored, setRestored] =
    useState<Awaited<ReturnType<typeof recoverMember>>>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (lock.current || !input.current) return;
    const form = e.currentTarget;
    lock.current = true;
    setPending(true);
    setError("");
    setVisible(false);
    try {
      const result = await recoverMember(invite.code, input.current.value);
      form.reset();
      setRestored(result);
    } catch (err) {
      // 応答が失われても、サーバーではすでに移行が済んでいることがある。
      setError(
        err instanceof EventError
          ? explain(err)
          : "復旧結果を確認できませんでした。このブラウザで招待リンクを開き直してください。イベントが開けば復旧済みです。新しいコードはイベントから再発行できます。",
      );
      setPending(false);
      lock.current = false;
    }
  }
  if (restored) {
    return (
      <section className="panel event-form restore-result">
        <div className="form-symbol">
          <ShieldCheck />
        </div>
        <h1>参加情報を復旧しました</h1>
        <p className="invite-title">{invite.title}</p>
        <p className="status-message">
          以前のコードは使用済みです。次の機種変更に備えて、新しいコードを保存してください。
        </p>
        <SavedCode code={restored.replacement} />
        <button
          className="primary"
          onClick={() => router.replace("/events/" + restored.eventId)}
        >
          イベントを開く
          <ArrowRight />
        </button>
      </section>
    );
  }
  return (
    <form
      className="panel event-form restore-form"
      method="post"
      autoComplete="off"
      onSubmit={submit}
    >
      <div className="form-symbol">
        <KeyRound />
      </div>
      <h1>復旧コードで戻る</h1>
      <p className="invite-title">{invite.title}</p>
      <p className="status-message">
        復旧すると、このイベントの参加情報が今のブラウザに移ります。以前のブラウザでは、同じ参加者として開けなくなります。
      </p>
      <label htmlFor="recovery-input">復旧コード</label>
      <div className="code-input">
        <input
          ref={input}
          id="recovery-input"
          type={visible ? "text" : "password"}
          required
          maxLength={90}
          autoCorrect="off"
          autoCapitalize="characters"
          spellCheck={false}
          autoComplete="off"
          placeholder="英数字30文字"
          disabled={pending}
          aria-describedby="code-hint"
        />
        <button
          type="button"
          onClick={() => setVisible(!visible)}
          disabled={pending}
          aria-label={visible ? "入力を隠す" : "入力を表示"}
        >
          {visible ? <EyeOff size={20} /> : <Eye size={20} />}
        </button>
      </div>
      <small id="code-hint">
        ハイフンは省略できます。発行した本人だけが入力してください。
      </small>
      {error && <Problem message={error} />}
      <button className="primary" type="submit" disabled={pending}>
        {pending ? (
          <>
            <LoaderCircle className="spin" />
            復旧中…
          </>
        ) : (
          <>
            このブラウザに引き継ぐ
            <ArrowRight />
          </>
        )}
      </button>
      <button
        type="button"
        className="text-action cancel-restore"
        disabled={pending}
        onClick={cancel}
      >
        招待画面に戻る
      </button>
      <details className="recovery-help">
        <summary>コードが見つからないとき</summary>
        <p>
          参加したブラウザでイベントを開き、「復旧コード」から発行・再発行してください。元のブラウザもコードも使えない場合、名前だけでは復旧できません。
        </p>
      </details>
    </form>
  );
}

function ChooseName({ invite }: { invite: Invite }) {
  const router = useRouter();
  const [choice, setChoice] = useState<Invite["choices"][number] | "new">();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);

  function back() {
    setChoice(undefined);
    setError("");
  }

  async function join(key: string) {
    if (lock.current) return;
    lock.current = true;
    setSaving(true);
    setError("");
    try {
      const id = await claimMember(invite.code, key);
      router.replace("/events/" + id);
    } catch (err) {
      lock.current = false;
      setSaving(false);
      setError(explain(err));
    }
  }

  if (choice === "new")
    return (
      <>
        <EventForm invite={invite} />
        <button type="button" className="text-action" onClick={back}>
          名前の一覧に戻る
        </button>
      </>
    );

  return (
    <section className="event-form invitation choose-name">
      <h1>{invite.title}</h1>
      {choice ? (
        <>
          <p className="invited">この名前で参加しますか？</p>
          <div className="invite-title">{choice.name}</div>
          <p className="hint">
            この人の立替額と負担額を引き継ぎます。参加すると、このイベントの会計を全員で閲覧・編集できます。
          </p>
          {error && <Problem message={error} retry={() => location.reload()} />}
          <button
            type="button"
            className="primary"
            disabled={saving}
            onClick={() => join(choice.key)}
          >
            {saving ? "参加中…" : "この名前で参加する"} <ArrowRight size={18} />
          </button>
          <button
            type="button"
            className="text-action"
            disabled={saving}
            onClick={back}
          >
            選び直す
          </button>
        </>
      ) : (
        <>
          <p className="invited">あなたは誰ですか？</p>
          <ul className="name-options">
            {invite.choices.map((person) => (
              <li key={person.key}>
                <button type="button" onClick={() => setChoice(person)}>
                  <span>{person.name}</span>
                  <ChevronRight size={20} />
                </button>
              </li>
            ))}
          </ul>
          {invite.full ? (
            <p className="hint">
              定員の20人に達しています。登録済みの名前を選んでください。
            </p>
          ) : (
            <button
              type="button"
              className="text-action join-new"
              onClick={() => setChoice("new")}
            >
              <Plus size={18} /> 新しく参加する
            </button>
          )}
        </>
      )}
    </section>
  );
}

export function InvitePanel({ invite }: { invite: Invite }) {
  const [restore, setRestore] = useState(false);
  if (restore)
    return <Restore invite={invite} cancel={() => setRestore(false)} />;
  return (
    <>
      {invite.unavailable ? (
        <section className="panel event-form">
          <h1>{invite.title}</h1>
          <Problem message={invite.unavailable} />
        </section>
      ) : invite.choices.length ? (
        <ChooseName invite={invite} />
      ) : (
        <EventForm invite={invite} />
      )}
      <section className="recovery-entry">
        <button
          type="button"
          className="text-action"
          onClick={() => setRestore(true)}
        >
          <KeyRound />
          復旧コードで戻る
        </button>
      </section>
    </>
  );
}
