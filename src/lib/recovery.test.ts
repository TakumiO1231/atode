import { expect, test } from "vitest";
import { displayRecoveryCode, normalizeRecoveryCode } from "./recovery";

const example = "ABCDE23456FGHJK78923LMNPQ45678";

test("コピーした6組の文字列をそのまま復旧に使える", () => {
  const shown = displayRecoveryCode(example);
  expect(shown).toBe("ABCDE-23456-FGHJK-78923-LMNPQ-45678");
  expect(normalizeRecoveryCode(shown)).toBe(example);
  expect(normalizeRecoveryCode(example)).toBe(example);
});

test("全角、小文字、ハイフンの違い、空白や改行を吸収する", () => {
  expect(
    normalizeRecoveryCode(
      " ａｂｃｄｅ－２３４５６\nFghjkー78923　lmnpq‑45678 ",
    ),
  ).toBe(example);
});

test("誤入力を別の文字として読み替えたり、末尾を勝手に切り取ったりしない", () => {
  for (const input of [
    "",
    example.slice(1),
    example + "A",
    "https://example.invalid/join#" + example,
    ...["0", "1", "i", "O", "/", "#", "ß", "あ"].map(
      (x) => x + example.slice(1),
    ),
  ]) {
    expect(normalizeRecoveryCode(input)).toBeNull();
    expect(() => displayRecoveryCode(input)).toThrow("invalid_recovery_format");
  }
});
