"use client";

import { useRef, useState } from "react";
import { ChevronDown, UsersRound } from "lucide-react";
import { allocate, type RoundingMode } from "@/lib/calculation/allocation";
import type { Unit } from "@/lib/calculation/types";
import type { Bill, Round } from "@/lib/events";
import { LedgerSheet, type EditorProps } from "./ledger-sheet";

type Person = Round["people"][number];
type Line = {
  person: Person;
  paid: string;
  fixed: string;
  weight: string;
  included: boolean;
};

const yen = (value: number) => "¥" + value.toLocaleString("ja-JP");
function parseAmount(text: string) {
  const s = text.normalize("NFKC").trim();
  if (!s) return 0;
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s)) return NaN;
  return Number(s.replaceAll(",", ""));
}

function inputLines(round: Round, bill?: Bill): Line[] {
  return round.people
    .filter(
      (m) =>
        !m.left_at ||
        bill?.allocations.some((a) => a.member_id === m.id) ||
        bill?.payments.some((p) => p.member_id === m.id),
    )
    .map((person) => {
      const payment = bill?.payments.find((p) => p.member_id === person.id);
      const part = bill?.allocations.find((a) => a.member_id === person.id);
      const included =
        !bill || !!(part?.weight || part?.fixed_yen || part?.yen);
      // 旧データに配分条件がなければ、登録済みの金額を固定して開く。
      return {
        person,
        paid: payment ? String(payment.yen) : "",
        fixed: String(part?.fixed_yen ?? part?.yen ?? 0),
        weight: included ? String(part?.weight ?? (part ? 0 : 1)) : "1",
        included,
      };
    });
}

function preview(
  total: number,
  lines: Line[],
  payer: string,
  multiple: boolean,
  unit: Unit,
  mode: RoundingMode,
  choice: string,
) {
  if (total === 0) return { error: "", result: null };
  if (!multiple && !payer)
    return { error: "立て替えた人を選んでください。", result: null };
  if (!lines.some((line) => line.included))
    return { error: "負担する人を選んでください。", result: null };
  try {
    const result = allocate(
      total,
      lines.map((line) => ({
        member_id: line.person.id,
        paid: multiple
          ? parseAmount(line.paid)
          : line.person.id === payer
            ? total
            : 0,
        fixed_yen: line.included ? parseAmount(line.fixed) : 0,
        weight: line.included ? parseAmount(line.weight) : 0,
      })),
      unit,
      mode,
      choice,
    );
    return { result, error: result.error };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "金額を確認してください。",
      result: null,
    };
  }
}

export function BillForm({
  actions,
  event,
  round,
  bill,
  onClose,
  stale,
}: EditorProps & { round: Round; bill?: Bill }) {
  const id = useRef(bill?.id);
  const [title, setTitle] = useState(bill?.title ?? "");
  const [amount, setAmount] = useState(bill ? String(bill.total_yen) : "");
  const [lines, setLines] = useState(() => inputLines(round, bill));
  const [multiple, setMultiple] = useState((bill?.payments.length ?? 0) > 1);
  const [payer, setPayer] = useState(
    (multiple ? "" : bill?.payments[0]?.member_id) ??
      lines.find((l) => l.person.id === event.me)?.person.id ??
      lines[0]?.person.id ??
      "",
  );
  const [unit, setUnit] = useState<Unit>((bill?.rounding_unit ?? 1) as Unit);
  const [mode, setMode] = useState<RoundingMode>(
    (bill?.rounding_mode ?? "nearest") as RoundingMode,
  );
  const [choice, setChoice] = useState(bill?.remainder_member_id ?? "");
  const [expanded, setExpanded] = useState(
    () =>
      lines.some((l) => l.included && (l.fixed !== "0" || l.weight !== "1")) ||
      unit !== 1 ||
      mode !== "nearest",
  );
  const total = parseAmount(amount);
  const { result, error } =
    amount.trim() && total === 0
      ? { result: null, error: "合計金額は1円以上で入力してください。" }
      : preview(total, lines, payer, multiple, unit, mode, choice);
  const label = (id: string | null) =>
    lines.find((line) => line.person.id === id)?.person.label;
  const people = lines.filter((line) => line.included);
  function change(index: number, update: Partial<Line>) {
    setLines(
      lines.map((line, i) => (i === index ? { ...line, ...update } : line)),
    );
  }
  function applyGroup(source: Line) {
    setLines(
      lines.map((line) =>
        line.person.group === source.person.group && line.included
          ? { ...line, fixed: source.fixed, weight: source.weight }
          : line,
      ),
    );
  }
  async function save() {
    if (!result || error) return;
    id.current ??= crypto.randomUUID();
    await actions.saveExpense(
      event,
      {
        id: id.current,
        round_id: round.id,
        title: title.trim(),
        total_yen: total,
        rounding_mode: mode,
        rounding_unit: unit,
        remainder_member_id: result.recipient,
        entries: result.entries,
      },
      !!bill,
    );
  }

  return (
    <LedgerSheet
      heading={bill ? "会計を編集" : "会計を登録"}
      button={bill ? "変更を保存" : "会計を登録"}
      stale={stale}
      onClose={onClose}
      disabled={!title.trim() || !result || !!error}
      save={save}
    >
      <div className="round-label">
        <span>{round.name}</span>
        <UsersRound size={16} />
        {lines.length}人
      </div>
      <label className="field">
        会計名
        <input
          required
          placeholder="例）居酒屋、タクシー"
          value={title}
          maxLength={60}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="field">
        合計金額（円）
        <input
          className="total-input"
          inputMode="numeric"
          placeholder="0"
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>

      <div className="section-heading">
        <h3>立て替えた人</h3>
        <label className="switch-payers">
          <input
            type="checkbox"
            checked={multiple}
            onChange={(e) => {
              if (!e.target.checked) {
                const contributors = lines.filter(
                  (line) => parseAmount(line.paid) > 0,
                );
                if (contributors.length)
                  setPayer(
                    contributors.length === 1 ? contributors[0].person.id : "",
                  );
              }
              setMultiple(e.target.checked);
              setChoice("");
            }}
          />
          複数人で立替
        </label>
      </div>
      {multiple ? (
        lines.map((line, i) => (
          <label key={line.person.id} className="person-input">
            {line.person.label}
            <input
              inputMode="numeric"
              value={line.paid}
              aria-label={line.person.label + "の立替額"}
              placeholder="0"
              onChange={(e) => {
                change(i, { paid: e.target.value });
                setChoice("");
              }}
            />
          </label>
        ))
      ) : (
        <select
          aria-label="立て替えた人"
          value={payer}
          onChange={(e) => setPayer(e.target.value)}
        >
          {!payer && <option value="">選んでください</option>}
          {lines.map(({ person: m }) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      )}

      <div className="section-heading">
        <h3>負担する人（{people.length}人）</h3>
        <button
          type="button"
          className="text-action"
          onClick={() =>
            setLines(
              lines.map((l) => ({
                ...l,
                included: people.length !== lines.length,
              })),
            )
          }
        >
          {people.length === lines.length ? "全員解除" : "全員選択"}
        </button>
      </div>
      <div className="selection">
        {lines.map((line, i) => (
          <label key={line.person.id}>
            <input
              type="checkbox"
              checked={line.included}
              onChange={(e) => change(i, { included: e.target.checked })}
            />
            {line.person.label}
          </label>
        ))}
      </div>

      <button
        className="details-toggle"
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        詳細設定（固定額・比率・端数）
        <ChevronDown size={18} />
      </button>
      {expanded && (
        <div className="advanced">
          <p className="hint">
            先に固定額を引き、残りを比率で分けます。固定額だけ払う人の比率は0にしてください。
          </p>
          <div className="weights caption">
            <span>名前</span>
            <span>固定額（円）</span>
            <span>比率</span>
          </div>
          {lines.map(
            (line, i) =>
              line.included && (
                <div key={line.person.id}>
                  <div className="weights">
                    <span>{line.person.label}</span>
                    <input
                      inputMode="numeric"
                      aria-label={line.person.label + "の固定額"}
                      value={line.fixed}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => change(i, { fixed: e.target.value })}
                    />
                    <input
                      inputMode="numeric"
                      aria-label={line.person.label + "の比率"}
                      value={line.weight}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => change(i, { weight: e.target.value })}
                    />
                  </div>
                  {line.person.group &&
                    people.some(
                      (l) => l !== line && l.person.group === line.person.group,
                    ) && (
                      <button
                        className="text-action group-apply"
                        type="button"
                        onClick={() => applyGroup(line)}
                      >
                        「{line.person.group}」の全員に同じ設定を反映
                      </button>
                    )}
                </div>
              ),
          )}
          <div className="rounding">
            <label>
              端数単位
              <select
                value={unit}
                onChange={(e) => setUnit(Number(e.target.value) as Unit)}
              >
                {[1, 100, 500, 1000].map((n) => (
                  <option key={n} value={n}>
                    {n.toLocaleString("ja-JP")}円
                  </option>
                ))}
              </select>
            </label>
            <label>
              丸め方
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as RoundingMode)}
              >
                <option value="floor">切り捨て</option>
                <option value="nearest">四捨五入</option>
                <option value="ceil">切り上げ</option>
              </select>
            </label>
          </div>
        </div>
      )}
      {result && result.candidates.length > 1 && result.eligible.length > 0 && (
        <label className="field">
          端数を引き受ける人
          <select
            aria-label="端数を引き受ける人"
            value={result.recipient ?? ""}
            onChange={(e) => setChoice(e.target.value)}
          >
            <option value="">選んでください</option>
            {result.candidates.map((id) => (
              <option
                key={id}
                value={id}
                disabled={!result.eligible.includes(id)}
              >
                {label(id)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div aria-live="polite">
        {error && <p className="problem">{error}</p>}
        {result && !error && (
          <div className="preview">
            <h3>割り勘の内訳</h3>
            <div className="breakdown caption">
              <span>名前</span>
              <span>立替額</span>
              <span>負担額</span>
            </div>
            {result.entries
              .filter((s) => s.paid || s.weight || s.fixed_yen)
              .map((s) => (
                <div className="breakdown" key={s.member_id}>
                  <span>{label(s.member_id)}</span>
                  <span>{yen(s.paid)}</span>
                  <b>{yen(s.yen)}</b>
                </div>
              ))}
            {result.recipient && (
              <p className="adjustment">
                端数調整　{label(result.recipient)}の負担に{" "}
                {result.difference > 0 ? "+" : "−"}
                {Math.abs(result.difference).toLocaleString("ja-JP")}円
              </p>
            )}
          </div>
        )}
      </div>
    </LedgerSheet>
  );
}
