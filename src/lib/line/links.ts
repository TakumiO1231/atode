import { uuid } from "../uuid";

export function miniAppBase(id: string | undefined) {
  const value = id?.trim();
  return value && /^\d+-[a-zA-Z0-9_-]+$/.test(value)
    ? "https://miniapp.line.me/" + value
    : null;
}

export const liffId = process.env.NEXT_PUBLIC_LINE_LIFF_ID?.trim();
export const miniApp = miniAppBase(liffId);

export function invitationText(
  title: string,
  code: string,
  origin: string,
  app: string | null,
) {
  if (!uuid.test(code)) throw new Error("invalid_invite");
  // 招待は常に会専用のリンク。現在地の認証パラメータや復旧コードを含めない。
  const link = (app ?? new URL(origin).origin) + "/join#" + code;
  return (
    "「" +
    title +
    "」の割り勘に参加しよう！\n名前を確認して参加してください。\n" +
    link
  );
}

export function shareUrl(text: string) {
  return "https://line.me/R/share?text=" + encodeURIComponent(text);
}

// 表示名は編集可能なニックネームの初期値にだけ使う。絵文字の途中で切らない。
export function nickname(value: unknown) {
  if (typeof value !== "string") return "";
  const text = value.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim();
  if (text.length <= 24) return text;
  const parts = new Intl.Segmenter("ja", { granularity: "grapheme" }).segment(
    text,
  );
  let name = "";
  for (const { segment } of parts) {
    if (name.length + segment.length > 24) break;
    name += segment;
  }
  return name.trim();
}
