"use client";

import { useRef, useState } from "react";
import { ChevronDown, Check, Plus, UsersRound } from "lucide-react";
import { allocate, type RoundingMode } from "@/lib/calculation/allocation";
import type { Unit } from "@/lib/calculation/types";
import type { Bill, Round } from "@/lib/events";
import { billName, continuingMembers, nextRoundName } from "@/lib/rounds";
import { LedgerSheet, MemberChoices, type EditorProps } from "./ledger-sheet";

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

function inputLines(members: Person[], bill?: Bill): Line[] {
  return members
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
  if (!lines.length) return { error: "参加者を選んでください。", result: null };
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

function initialSplit(members: Person[], me: string, bill?: Bill) {
  const lines = inputLines(members, bill);
  const multiple = (bill?.payments.length ?? 0) > 1;
  const unit = (bill?.rounding_unit ?? 1) as Unit;
  const mode = (bill?.rounding_mode ?? "nearest") as RoundingMode;
  return {
    lines,
    multiple,
    unit,
    mode,
    payer:
      (multiple ? "" : bill?.payments[0]?.member_id) ??
      lines.find((l) => l.person.id === me)?.person.id ??
      lines[0]?.person.id ??
      "",
    choice: bill?.remainder_member_id ?? "",
    expanded:
      lines.some((l) => l.included && (l.fixed !== "0" || l.weight !== "1")) ||
      unit !== 1 ||
      mode !== "nearest",
  };
}
type Split = ReturnType<typeof initialSplit>;

export function BillForm({
  actions,
  event,
  round: initialRound,
  bill,
  onClose,
  stale,
}: EditorProps & { round: Round; bill?: Bill }) {
  const id = useRef(bill?.id);
  const [title, setTitle] = useState(bill?.title ?? "");
  const [amount, setAmount] = useState(bill ? String(bill.total_yen) : "");
  const [selected, setSelected] = useState(initialRound.id);
  const [roundTitle, setRoundTitle] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Split>>({});
  const creating = selected === "new";
  const round = event.rounds.find((r) => r.id === selected) ?? initialRound;
  const next = nextRoundName(event.rounds.length);
  const name = creating ? roundTitle.trim() || next : round.name;
  const fallback = billName(
    name,
    creating ? [] : round.expenses.map((b) => b.title),
    bill ? round.expenses.findIndex((b) => b.id === bill.id) : -1,
  );
  // 金額と会計名を保ち、参加者・立替・配分の下書きだけを会ごとに切り替える。
  const inherited = continuingMembers(event);
  const split =
    drafts[selected] ??
    initialSplit(
      creating
        ? event.members.filter((m) => inherited.includes(m.id))
        : round.people,
      event.me,
      bill,
    );
  const { lines, multiple, payer, choice, unit, mode, expanded } = split;

  function updateSplit(change: Partial<Split>) {
    setDrafts((prev) => ({
      ...prev,
      [selected]: { ...(prev[selected] ?? split), ...change },
    }));
  }
  function setLines(lines: Line[]) {
    updateSplit({ lines, choice: "" });
  }
  function setAttendees(ids: string[]) {
    const updated = inputLines(
      event.members.filter((m) => ids.includes(m.id)),
    ).map((m) => lines.find((line) => line.person.id === m.person.id) ?? m);
    updateSplit({
      lines: updated,
      payer: ids.includes(payer) ? payer : "",
      choice: "",
    });
  }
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
    const draft = {
      id: id.current,
      title: title.trim() || fallback,
      total_yen: total,
      rounding_mode: mode,
      rounding_unit: unit,
      remainder_member_id: result.recipient,
      entries: result.entries,
    };
    if (creating) {
      await actions.addRoundWithExpense(
        event,
        name,
        lines.map((l) => l.person.id),
        draft,
      );
    } else {
      await actions.saveExpense(
        event,
        { ...draft, round_id: round.id },
        !!bill,
      );
    }
  }

  return (
    <LedgerSheet
      heading={bill ? "会計を編集" : "会計を追加"}
      button={
        bill ? "変更を保存" : creating ? next + "の会計を登録" : "会計を登録"
      }
      stale={stale}
      onClose={onClose}
      disabled={!result || !!error}
      save={save}
    >
      {bill ? (
        <div className="round-label">
          <span>{round.name}</span>
          <UsersRound size={16} />
          {lines.length}人
        </div>
      ) : (
        <div className="round-picker">
          {event.rounds.length === 1 ? (
            <button
              type="button"
              className="round-label"
              aria-pressed={!creating}
              onClick={() => setSelected(initialRound.id)}
            >
              {initialRound.name}（{initialRound.people.length}人）
            </button>
          ) : (
            <div className="round-label" data-selected={!creating}>
              <select
                aria-label="会計を追加する会"
                value={creating ? "" : selected}
                onChange={(e) => setSelected(e.target.value)}
              >
                {creating && (
                  <option value="" disabled>
                    登録済みの会
                  </option>
                )}
                {event.rounds.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}（{r.people.length}人）
                  </option>
                ))}
              </select>
              <ChevronDown size={17} />
            </div>
          )}
          <button
            type="button"
            aria-pressed={creating}
            onClick={() => setSelected("new")}
          >
            {creating ? <Check size={17} /> : <Plus size={17} />}
            {next}
          </button>
        </div>
      )}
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

      {creating && (
        <div className="attendance">
          <h3>
            {next}の参加者（{lines.length}人）
          </h3>
          <p className="hint">参加する人にチェックを入れてください。</p>
          <MemberChoices
            members={event.members}
            ids={lines.map((l) => l.person.id)}
            onChange={setAttendees}
          />
        </div>
      )}
      <div className="section-heading">
        <h3>立て替えた人</h3>
        <label className="switch-payers">
          <input
            type="checkbox"
            checked={multiple}
            onChange={(e) => {
              const contributors = lines.filter(
                (line) => parseAmount(line.paid) > 0,
              );
              updateSplit({
                multiple: e.target.checked,
                payer:
                  e.target.checked || !contributors.length
                    ? payer
                    : contributors.length === 1
                      ? contributors[0].person.id
                      : "",
                choice: "",
              });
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
              }}
            />
          </label>
        ))
      ) : (
        <select
          aria-label="立て替えた人"
          value={payer}
          onChange={(e) => updateSplit({ payer: e.target.value, choice: "" })}
        >
          {!payer && <option value="">選んでください</option>}
          {lines.map(({ person: m }) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      )}

      {(!creating || expanded || people.length !== lines.length) && (
        <>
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
          <MemberChoices
            members={lines.map((l) => l.person)}
            ids={people.map((l) => l.person.id)}
            onChange={(ids) =>
              setLines(
                lines.map((l) => ({
                  ...l,
                  included: ids.includes(l.person.id),
                })),
              )
            }
          />
        </>
      )}
      <label className="field">
        会計名（任意）
        <input
          placeholder={fallback}
          value={title}
          maxLength={60}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>

      <button
        className="details-toggle"
        type="button"
        aria-expanded={expanded}
        onClick={() => updateSplit({ expanded: !expanded })}
      >
        {creating
          ? "詳細設定（負担する人・比率など）"
          : "詳細設定（固定額・比率・端数）"}
        <ChevronDown size={18} />
      </button>
      {expanded && (
        <div className="advanced">
          {creating && (
            <label className="field">
              会の名前（任意）
              <input
                placeholder={next}
                value={roundTitle}
                maxLength={40}
                onChange={(e) => setRoundTitle(e.target.value)}
              />
            </label>
          )}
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
                onChange={(e) =>
                  updateSplit({
                    unit: Number(e.target.value) as Unit,
                    choice: "",
                  })
                }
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
                onChange={(e) =>
                  updateSplit({
                    mode: e.target.value as RoundingMode,
                    choice: "",
                  })
                }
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
            onChange={(e) => updateSplit({ choice: e.target.value })}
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
