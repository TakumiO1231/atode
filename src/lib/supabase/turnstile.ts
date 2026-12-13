// サイトキーを設定した環境で、匿名セッションを新規作成するときだけ読み込む。
// 判定は Supabase Auth に任せる。秘密鍵や検証トークンを保存しない。
type Turnstile = {
  render: (
    node: HTMLElement,
    options: {
      sitekey: string;
      size: "compact";
      language: "ja";
      callback: (token: string) => void;
      "error-callback": () => void;
      "expired-callback": () => void;
      "timeout-callback": () => void;
    },
  ) => string | undefined;
  remove: (id: string) => void;
};

function api() {
  return (window as Window & { turnstile?: Turnstile }).turnstile;
}

export function challenge(sitekey: string) {
  return new Promise<string>((resolve, reject) => {
    const dialog = document.createElement("dialog");
    dialog.className = "verification";
    dialog.setAttribute("aria-label", "アクセスの確認");
    const heading = document.createElement("p");
    heading.textContent = "アクセスを確認しています";
    const container = document.createElement("div");
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "text-action";
    cancel.textContent = "キャンセル";
    dialog.append(heading, container, cancel);
    document.body.append(dialog);

    let finished = false;
    let widget: string | undefined;
    const script = document.createElement("script");
    const timeout = window.setTimeout(() => finish(), 120000);

    function finish(token?: string) {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      if (!api()) script.remove();
      if (widget) api()?.remove(widget);
      dialog.close();
      dialog.remove();
      if (token) resolve(token);
      else reject(new Error("captcha_unavailable"));
    }
    function render() {
      if (finished) return;
      try {
        widget = api()?.render(container, {
          sitekey,
          size: "compact",
          language: "ja",
          callback: (token) => finish(token),
          "error-callback": () => finish(),
          "expired-callback": () => finish(),
          "timeout-callback": () => finish(),
        });
        if (!widget) finish();
      } catch {
        finish();
      }
    }
    cancel.onclick = () => finish();
    dialog.oncancel = () => finish();
    dialog.showModal();
    if (api()) return render();
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = render;
    script.onerror = () => finish();
    document.head.append(script);
  });
}
