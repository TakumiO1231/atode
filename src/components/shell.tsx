"use client";

import Link from "next/link";
import { useRef } from "react";
import {
  CircleHelp,
  X,
  ArrowLeft,
  LoaderCircle,
  RotateCw,
  UserRoundPlus,
  Smartphone,
  ClipboardPenLine,
  ArrowRightLeft,
  History,
} from "lucide-react";

export function Header() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <header className="container-main topbar">
      <Link className="brand" href="/" aria-label="atode. ホーム">
        atode<span>.</span>
      </Link>
      <button className="help" onClick={() => dialog.current?.showModal()}>
        <CircleHelp size={18} />
        使い方
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="guide"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <div className="panel guide">
          <button
            className="close"
            aria-label="閉じる"
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
          <h2 id="guide">atode. の使い方</h2>
          <h3>
            <ClipboardPenLine /> イベントを作る
          </h3>
          <p>
            飲み会や旅行の名前と、自分の表示名を入力します。メール登録は不要です。
          </p>
          <h3>
            <UserRoundPlus /> 友だちを招待する
          </h3>
          <p>
            イベントから招待リンクをコピーして、参加する人だけに送ります。受け取った人は名前を入れると参加できます。
          </p>
          <h3>
            <Smartphone /> イベントに戻る
          </h3>
          <p>
            ホームの「イベント一覧」で、進行中・終了済みを切り替えたり、名前で検索したりできます。金額は自分の支払い・受け取りと会計全体の合計に分かれています。
          </p>
          <p>
            機種変更やデータ削除の前に「復旧コード」をイベントごとに発行し、自分だけで保管してください。新しいブラウザでは元の招待リンクを開き、「復旧コードで戻る」を選びます。
          </p>
          <h3>
            <ArrowRightLeft />
            精算する
          </h3>
          <p>
            「会計を追加」で立替額と負担する人を入力します。二次会は「次の会を追加」から参加者を選びます。
          </p>
          <h3>
            <History />
            変更を確認する
          </h3>
          <p>
            「変更履歴」で誰が何を変えたか確認できます。イベントを終了すると閲覧のみになり、参加者は誰でも再開できます。
          </p>
          <p className="callout">
            「送金の内訳」で相手と金額を確認できます。「全員分」から精算結果をコピーできます。アプリからお金は送られません。
            <Link
              className="underline"
              href="/sample"
              onClick={() => dialog.current?.close()}
            >
              精算のサンプルを見る
            </Link>
          </p>
        </div>
      </dialog>
    </header>
  );
}
export function Back() {
  return (
    <Link className="back" href="/">
      <ArrowLeft size={18} />
      ホームに戻る
    </Link>
  );
}
export function Busy() {
  return (
    <p role="status" className="status">
      <LoaderCircle className="spin" size={21} />
      読み込み中…
    </p>
  );
}
export function Problem({
  message,
  retry,
}: {
  message: string;
  retry?: () => void;
}) {
  return (
    <div role="alert" className="problem">
      {message}
      {retry && (
        <button onClick={retry}>
          <RotateCw size={16} />
          再読み込み
        </button>
      )}
    </div>
  );
}
