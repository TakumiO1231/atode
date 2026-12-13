"use client";

import { useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Ellipsis,
  SlidersHorizontal,
} from "lucide-react";
import { allocate, type RoundingMode } from "@/lib/calculation/allocation";
import type { Unit } from "@/lib/calculation/types";
import type { Bill, EventDetails, Round } from "@/lib/events";
import { billName, nextRoundName } from "@/lib/rounds";
import {
  parseAmount,
  isIncluded,
  defaultShares,
  memberLabel,
  billDestination,
} from "@/lib/bill-input";
import { LedgerSheet, MemberChoices, type EditorProps } from "./ledger-sheet";

type Method = "equal" | "fixed" | "ratio";
type Person = Round["people"][number];
type Line = {
  person: Person;
  paid: string;
  fixed: string;
  weight: string;
  included: boolean;
};

const yen = (value: number) => "¥" + value.toLocaleString("ja-JP");
function inputLines(
  members: Person[],
  defaults: string[],
  bill?: Bill,
): Line[] {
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
      const included = bill
        ? !!part && isIncluded(part)
        : defaults.includes(person.id);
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

function initialSplit(
  members: Person[],
  me: string,
  round: Round,
  bill?: Bill,
) {
  const lines = inputLines(members, defaultShares(round), bill);
  lines.sort((a, b) => Number(b.person.id === me) - Number(a.person.id === me));
  const multiple = (bill?.payments.length ?? 0) > 1;
  const unit = (bill?.rounding_unit ?? 1) as Unit;
  const mode = (bill?.rounding_mode ?? "nearest") as RoundingMode;
  const included = lines.filter((line) => line.included);
  const method: Method =
    included.length && included.every((l) => l.weight === "0")
      ? "fixed"
      : included.every((l) => l.fixed === "0" && l.weight === "1") &&
          unit === 1 &&
          mode === "nearest"
        ? "equal"
        : "ratio";
  return {
    lines,
    method,
    multiple,
    unit,
    mode,
    payer:
      (multiple ? "" : bill?.payments[0]?.member_id) ??
      lines.find((l) => l.person.id === me)?.person.id ??
      lines[0]?.person.id ??
      "",
    choice: bill?.remainder_member_id ?? "",
    expanded: method !== "equal",
  };
}
type Split = ReturnType<typeof initialSplit>;

export function BillForm({
  actions,
  event,
  current,
  round: initialRound,
  bill,
  onClose,
  onSaveError,
  stale,
}: EditorProps & { current: EventDetails; round: Round; bill?: Bill }) {
  const id = useRef(bill?.id);
  const [title, setTitle] = useState(bill?.title ?? "");
  const [amount, setAmount] = useState(
    bill ? bill.total_yen.toLocaleString("ja-JP") : "",
  );
  const [options, setOptions] = useState(false);
  const optionsRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(initialRound.id);
  const [roundTitle, setRoundTitle] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Split>>({});
  const creating = selected === "new";
  const round = event.rounds.find((r) => r.id === selected) ?? initialRound;
  const liveRound = current.rounds.find((r) => r.id === round.id) ?? round;
  const next = nextRoundName(event.rounds.length);
  // 通常は前回の選択を引き継ぐ。編集と過去の会への追加はその会の範囲で行う。
  const latest = round.id === initialRound.id;
  // 次の会は今の会と同じ下書きを使い、立替者や割る人の選択を保つ。
  const base =
    drafts[round.id] ??
    initialSplit(
      !bill && latest ? event.members : round.people,
      event.me,
      round,
      bill,
    );
  // 金額・立替・割り方は入力開始時のままにして、合流した人だけ未選択で追加する。
  // 同名の参加者が増えると表示名が変わるため、照合にはIDを使う。
  const extra =
    current === event
      ? []
      : liveRound.people.filter(
          (m) => !m.left_at && !event.members.some((old) => old.id === m.id),
        );
  const joinedIds = new Set(extra.map((m) => m.id));
  const split =
    current === event
      ? base
      : {
          ...base,
          lines: [
            ...base.lines.map((line) => ({
              ...line,
              person:
                current.allMembers.find((m) => m.id === line.person.id) ??
                line.person,
            })),
            ...inputLines(
              extra.filter(
                (m) => !base.lines.some((l) => l.person.id === m.id),
              ),
              [],
            ).map((line) => ({
              ...line,
              weight: base.method === "fixed" ? "0" : "1",
            })),
          ],
        };
  const { lines, multiple, payer, choice, unit, mode, expanded, method } =
    split;

  function updateSplit(change: Partial<Split>) {
    setDrafts((prev) => ({
      ...prev,
      [round.id]: { ...split, ...change },
    }));
  }
  function setLines(lines: Line[]) {
    updateSplit({
      lines:
        method === "fixed" ? lines.map((l) => ({ ...l, weight: "0" })) : lines,
      choice: "",
    });
  }
  const total = parseAmount(amount);
  const { result, error: allocationError } =
    amount.trim() && total === 0
      ? { result: null, error: "合計金額は1円以上で入力してください。" }
      : preview(total, lines, payer, multiple, unit, mode, choice);
  const label = (id: string | null) => {
    const person = lines.find((line) => line.person.id === id)?.person;
    return person ? memberLabel(person, event.me) : "";
  };
  const people = lines.filter((line) => line.included);
  const fixedTotal = people.reduce(
    (sum, line) => sum + parseAmount(line.fixed),
    0,
  );
  const difference = Math.abs(total - fixedTotal);
  const error =
    method === "fixed" &&
    total > 0 &&
    Number.isFinite(difference) &&
    difference > 0 &&
    people.length
      ? "負担額の合計が" +
        yen(difference) +
        (total > fixedTotal ? "不足しています。" : "多くなっています。")
      : allocationError;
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
  const { newRound, rows } = billDestination(
    liveRound,
    result?.entries ?? [],
    creating,
    joinedIds,
  );
  const name = newRound ? roundTitle.trim() || next : round.name;
  const fallback = billName(
    name,
    newRound ? [] : round.expenses.map((b) => b.title),
    bill ? round.expenses.findIndex((b) => b.id === bill.id) : -1,
  );
  const parts =
    result?.entries
      .filter((item) => people.some((l) => l.person.id === item.member_id))
      .map((a) => a.yen) ?? [];
  const low = Math.min(...parts),
    high = Math.max(...parts);
  const each =
    error || !parts.length
      ? error
        ? "—"
        : "¥0"
      : low === high
        ? yen(low)
        : yen(low) + "〜" + yen(high);
  function setMethod(value: Method) {
    if (value === method) return;
    if (value === "ratio") return updateSplit({ method: value });
    updateSplit({
      method: value,
      choice: "",
      unit: 1,
      mode: "nearest",
      lines: lines.map((l) => ({
        ...l,
        fixed:
          value === "equal"
            ? "0"
            : String(
                result?.entries.find((a) => a.member_id === l.person.id)?.yen ??
                  0,
              ),
        weight: value === "equal" ? "1" : "0",
      })),
    });
  }
  function choosePayer(value: string) {
    updateSplit({
      multiple: value === "multiple",
      payer: value === "multiple" ? "" : value,
      choice: "",
    });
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
      entries: rows,
    };
    if (newRound) {
      await actions.addRoundWithExpense(
        current,
        name,
        rows.map((l) => l.member_id),
        draft,
      );
    } else {
      await actions.saveExpense(
        current,
        { ...draft, round_id: round.id },
        !!bill,
      );
    }
  }
  const amountLength = amount.length || 1;
  const width = amountLength - (amount.match(/,/g)?.length ?? 0) * 0.55;
  return (
    <LedgerSheet
      heading={bill ? "会計を編集" : "会計を追加"}
      button={bill ? "変更を保存" : "会計を登録"}
      stale={stale}
      onClose={onClose}
      onSaveError={onSaveError}
      disabled={!result || !!error}
      save={save}
      billOptions={
        <button
          type="button"
          className="bill-settings"
          aria-label="会計名と会の設定"
          aria-expanded={options}
          onClick={() => {
            if (!options)
              optionsRef.current?.closest(".sheet-body")?.scrollTo({ top: 0 });
            setOptions(!options);
          }}
        >
          <Ellipsis size={23} />
        </button>
      }
    >
      <div ref={optionsRef} hidden={!options} className="bill-options">
        <label className="field">
          会計名（任意）
          <input
            placeholder={fallback}
            value={title}
            maxLength={60}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        {bill ? (
          <p className="hint">{round.name}</p>
        ) : (
          <label className="field">
            会計を追加する会
            <select
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
            >
              {event.rounds.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
              <option value="new">＋ {next}を作る</option>
            </select>
          </label>
        )}
        {newRound && (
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
      </div>
      <label
        className="amount-entry"
        style={{
          fontSize:
            "clamp(22px, min(14vw, " +
            80 / (width * 0.63 + 1) +
            "vw), " +
            Math.min(58, Math.floor(435 / (width * 0.63 + 1))) +
            "px)",
        }}
      >
        <span aria-hidden="true">¥</span>
        <input
          className="total-input"
          inputMode="numeric"
          autoComplete="off"
          enterKeyHint="done"
          aria-label="会計金額（円）"
          placeholder="0"
          required
          value={amount}
          style={{ width: width * 0.635 + 0.1 + "em" }}
          onChange={(e) => {
            const input = e.target;
            const raw = input.value.normalize("NFKC");
            const native = e.nativeEvent as InputEvent;
            if (
              native.isComposing ||
              !/^\d[\d,]*$/.test(raw) ||
              (native.inputType !== "insertText" &&
                !native.inputType?.startsWith("delete") &&
                !Number.isFinite(parseAmount(raw)))
            ) {
              setAmount(input.value);
              return;
            }
            const digits = raw.replaceAll(",", "");
            if (digits.length > 10) {
              setAmount(input.value);
              return;
            }
            const formatted = Number(digits).toLocaleString("ja-JP");
            const before = raw
              .slice(0, input.selectionStart ?? raw.length)
              .replaceAll(",", "").length;
            let pos = 0,
              n = 0;
            while (pos < formatted.length && n < before)
              if (formatted[pos++] !== ",") n++;
            input.value = formatted;
            input.setSelectionRange(pos, pos);
            setAmount(formatted);
          }}
        />
      </label>
      {(!latest || newRound) && (
        <p className="round-note">
          {name}に登録{newRound && !creating ? "（メンバーが再合流）" : ""}
        </p>
      )}
      <label className="payer-line">
        <span>払った人</span>
        <select
          aria-label="払った人"
          value={multiple ? "multiple" : payer}
          onChange={(e) => choosePayer(e.target.value)}
        >
          {!payer && !multiple && <option value="">選んでください</option>}
          {lines.map(({ person: m }) => (
            <option key={m.id} value={m.id}>
              {label(m.id)}
            </option>
          ))}
          {lines.length > 1 && <option value="multiple">複数人で立替</option>}
        </select>
        <ChevronRight size={18} />
      </label>
      {multiple &&
        lines.map((l, i) => (
          <label key={l.person.id} className="person-input">
            {label(l.person.id)}
            <input
              inputMode="numeric"
              value={l.paid}
              aria-label={l.person.label + "の立替額"}
              placeholder="0"
              onChange={(e) => change(i, { paid: e.target.value })}
            />
          </label>
        ))}
      <div className="split-heading">
        <h3>割る人</h3>
        {lines.length > 6 && (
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
        )}
        <span>{people.length}人</span>
      </div>
      {extra.length > 0 && (
        <p className="join-note" role="status">
          {extra.length === 1
            ? extra[0].label + "さんが参加しました。"
            : extra.length + "人が参加しました。"}
          {extra.every((m) => !people.some((l) => l.person.id === m.id)) &&
            "今回から含めるには名前をタップ。"}
        </p>
      )}
      <MemberChoices
        me={event.me}
        members={lines.map((l) => l.person)}
        ids={people.map((l) => l.person.id)}
        onChange={(ids) =>
          setLines(
            lines.map((l) => ({ ...l, included: ids.includes(l.person.id) })),
          )
        }
      />
      <div className="per-person" aria-live="polite">
        <span>1人あたり</span>
        <strong className={each.length > 10 ? "range" : ""}>{each}</strong>
      </div>
      <button
        type="button"
        className="split-toggle"
        aria-expanded={expanded}
        onClick={() => updateSplit({ expanded: !expanded })}
      >
        <SlidersHorizontal size={19} />
        割り方を変更
        {method !== "equal" && !expanded && (
          <small>（{method === "fixed" ? "金額指定" : "詳細設定"}）</small>
        )}
        <ChevronDown size={16} />
      </button>
      {expanded && (
        <div className="advanced">
          <div className="method-switch" role="group" aria-label="割り方">
            <button
              type="button"
              aria-pressed={method === "equal"}
              onClick={() => setMethod("equal")}
            >
              均等
            </button>
            <button
              type="button"
              aria-pressed={method === "fixed"}
              onClick={() => setMethod("fixed")}
            >
              金額を指定
            </button>
            <button
              type="button"
              aria-pressed={method === "ratio"}
              onClick={() => setMethod("ratio")}
            >
              比率・端数
            </button>
          </div>
          {method === "fixed" &&
            lines.map(
              (l, i) =>
                l.included && (
                  <label className="person-input" key={l.person.id}>
                    {label(l.person.id)}（円）
                    <input
                      inputMode="numeric"
                      value={l.fixed}
                      aria-label={label(l.person.id) + "の負担額"}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) =>
                        change(i, { fixed: e.target.value, weight: "0" })
                      }
                    />
                  </label>
                ),
            )}
          {method === "ratio" && (
            <>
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
                        <span>{label(line.person.id)}</span>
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
                          onChange={(e) =>
                            change(i, { weight: e.target.value })
                          }
                        />
                      </div>
                      {line.person.group &&
                        people.some(
                          (l) =>
                            l !== line && l.person.group === line.person.group,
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
            </>
          )}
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
      <div aria-live="polite" className="bill-feedback">
        {error && <p className="problem">{error}</p>}
        {result &&
          !error &&
          (expanded ||
            multiple ||
            result.difference !== 0 ||
            method !== "equal") && (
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
