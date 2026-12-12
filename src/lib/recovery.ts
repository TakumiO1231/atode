// 読み間違えやすい I・O・0・1 は生成時から除外。全角入力やコピー時の改行に対応する。
export function normalizeRecoveryCode(input: string): string | null {
  const text = input.normalize("NFKC").replace(/[\s\-‐‑‒–—―−ー]/g, "");
  return /^[A-HJ-NP-Za-hj-np-z2-9]{30}$/.test(text) ? text.toUpperCase() : null;
}

export function displayRecoveryCode(code: string) {
  const normalized = normalizeRecoveryCode(code);
  if (!normalized) throw new Error("invalid_recovery_format");
  return normalized.match(/.{5}/g)!.join("-");
}
