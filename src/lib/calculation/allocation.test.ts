import { expect, test } from "vitest";
import { allocate, type Share } from "./allocation";

function line(
  member_id: string,
  paid: number,
  weight = 1,
  fixed_yen = 0,
): Share {
  return { member_id, paid, weight, fixed_yen };
}

test("複数立替、固定額＋比率、1円の調整", () => {
  const p = allocate(
    10001,
    [line("A", 6000, 2), line("B", 4001, 1, 1000)],
    100,
    "nearest",
    null,
  );
  expect(p.entries.map((e) => e.yen)).toEqual([6001, 4000]);
  expect(p.recipient).toBe("A");
});

test("端数がなければ、同額の立替者でも選択不要", () => {
  expect(
    allocate(2000, [line("A", 1000), line("B", 1000)], 500, "floor", null)
      .error,
  ).toBe("");
});

test("同額立替のときは手動選択し、選択前は確定できない", () => {
  const rows = [line("A", 500), line("B", 500), line("C", 0)];
  expect(allocate(1000, rows, 1, "floor", null).error).toContain("選んで");
  expect(allocate(1000, rows, 1, "floor", "C").error).toContain("選んで");
  expect(
    allocate(1000, rows, 1, "floor", "B").entries.map((s) => s.yen),
  ).toEqual([333, 334, 333]);
});

test("参加者を除外しても立替の記録は残る", () => {
  const p = allocate(
    900,
    [line("A", 900, 0), line("B", 0), line("C", 0)],
    1,
    "nearest",
    null,
  );
  expect(p.entries.map((s) => s.yen)).toEqual([0, 450, 450]);
  expect(p.entries[0].paid).toBe(900);
});
test("金額直接入力は丸めない", () => {
  const p = allocate(
    5000,
    [line("A", 5000, 0, 3050), line("B", 0, 0, 1950)],
    1000,
    "nearest",
    null,
  );
  expect(p.entries.map((s) => s.yen)).toEqual([3050, 1950]);
});
test("切り上げによるマイナス負担を禁止", () => {
  expect(
    allocate(
      100,
      [line("A", 100), line("B", 0), line("C", 0)],
      1000,
      "ceil",
      null,
    ).error,
  ).toContain("調整できません");
});
test("切り上げ分を最大立替者から差し引く", () => {
  expect(
    allocate(
      5001,
      [line("A", 5001), line("B", 0)],
      500,
      "ceil",
      null,
    ).entries.map((e) => e.yen),
  ).toEqual([2001, 3000]);
});
test("立替不足、比率なしの不足、固定額超過、重複、端数のある円は登録しない", () => {
  for (const rows of [
    [line("A", 999)],
    [line("A", 1000, 0, 900)],
    [line("A", 1000, 1, 1100)],
    [line("A", 1000), line("A", 0)],
    [line("A", 1000, 1, 0.5)],
  ])
    expect(() => allocate(1000, rows, 1, "floor", null)).toThrow();
});
test("1〜20人、全単位・全丸め方で確定した金額が一致する", () => {
  for (const unit of [1, 100, 500, 1000] as const)
    for (const mode of ["floor", "nearest", "ceil"] as const) {
      for (let n = 1; n <= 20; n++) {
        const rows = Array.from({ length: n }, (_, i) =>
          line("m" + i, i === 0 ? 1234567 : 0, 1 + (i % 3), i),
        );
        const result = allocate(1234567, rows, unit, mode, null);
        expect(result.error).toBe("");
        expect(result.entries.reduce((s, e) => s + e.yen, 0)).toBe(1234567);
        expect(
          result.entries.every(
            (e) => e.yen >= e.fixed_yen && Number.isInteger(e.yen),
          ),
        ).toBe(true);
      }
    }
});
