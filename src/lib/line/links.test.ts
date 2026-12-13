import { describe, expect, it } from "vitest";
import { invitationText, miniAppBase, nickname, shareUrl } from "./links";

const code = "12345678-1234-4123-a123-123456789abc";
const location = "https://app.example/events/1?redirect=secret#restore";

describe("LINEの共有文", () => {
  it("記号を含む会の名前と招待コードを、1つのパラメータで渡す", () => {
    const title = "忘年会 #1 & 2 100% 🍻";
    const text = invitationText(title, code, location, null);
    const url = new URL(shareUrl(text));
    expect(url.origin + url.pathname).toBe("https://line.me/R/share");
    expect([...url.searchParams]).toEqual([["text", text]]);
    expect(url.hash).toBe("");
    expect(text).toContain(title);
    expect(text.split("\n").at(-1)).toBe("https://app.example/join#" + code);
    expect(text).not.toMatch(/secret|restore/);
  });
  it("ミニアプリを設定済みの場合は会専用のパーマネントリンクにする", () => {
    const app = miniAppBase(" 12345-liff_A1 ");
    expect(app).toBe("https://miniapp.line.me/12345-liff_A1");
    expect(invitationText("旅行", code, location, app).split("\n").at(-1)).toBe(
      app + "/join#" + code,
    );
  });
  it("意図しないリンクや不正なコードを使わない", () => {
    for (const id of [
      undefined,
      "",
      "123",
      "123-x/other",
      "https://example.com",
      "123-x?q=1",
    ]) {
      expect(miniAppBase(id)).toBeNull();
    }
    expect(() => invitationText("旅行", code + "?x", location, null)).toThrow();
  });
});

describe("名前の入力候補", () => {
  it("空白と改行を整え、名前がない場合は空欄にする", () => {
    expect(nickname("  あ\r\nい\u2028う  ")).toBe("あ い う");
    expect(nickname(undefined)).toBe("");
    expect(nickname("   ")).toBe("");
  });
  it("入力欄の24文字制限を守り、絵文字を途中で切らない", () => {
    const prefix = "あ".repeat(22);
    expect(nickname(prefix + "🍵")).toBe(prefix + "🍵");
    expect(nickname(prefix + "👩‍💻さん")).toBe(prefix);
    expect(nickname("い".repeat(25))).toBe("い".repeat(24));
  });
});
