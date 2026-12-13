import { liffId, miniApp, nickname, shareUrl } from "./links";

type Liff = {
  init(options: { liffId: string }): Promise<void>;
  isInClient(): boolean;
  isLoggedIn(): boolean;
  getIDToken(): string | null;
  permission?: {
    query(
      scope: "profile",
    ): Promise<{ state: "prompt" | "granted" | "unavailable" }>;
    requestAll(): Promise<void>;
  };
  isApiAvailable(feature: "shareTargetPicker"): boolean;
  shareTargetPicker(
    messages: { type: "text"; text: string }[],
    options: { isMultiple: true },
  ): Promise<{ status: string } | undefined>;
};

function sdk() {
  return (window as Window & { liff?: Liff }).liff;
}

function loadSdk() {
  if (sdk()) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://static.line-scdn.net/liff/edge/2/sdk.js";
    script.referrerPolicy = "no-referrer";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("sdk_unavailable"));
    document.head.append(script);
  });
}

let initialization: Promise<Liff | null> | undefined;
let current: Liff | null = null;

// 初回リダイレクト時にも、移動先での再読み込み時にも実行する。
// 通常のウェブ利用には SDK のダウンロードも LINE ログインも不要。
export function lineReady(): Promise<Liff | null> {
  if (initialization) return initialization;
  if (!miniApp || !liffId || typeof window === "undefined")
    return Promise.resolve(null);
  const id = liffId;
  const launch =
    /(?:LIFF|Line)\//i.test(navigator.userAgent) ||
    /[?&]liff[.]/i.test(location.search) ||
    /[#&](?:context_token|feature_token)=/.test(location.hash);
  if (!launch) return Promise.resolve(null);
  initialization = new Promise((resolve) => {
    let done = false;
    const timer = setTimeout(() => finish(null), 9000);
    function finish(client: Liff | null) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      current = client;
      resolve(client);
    }
    loadSdk()
      .then(async () => {
        const client = sdk();
        if (done || !client) return finish(null);
        await client.init({ liffId: id });
        finish(client.isInClient() && client.isLoggedIn() ? client : null);
      })
      .catch(() => finish(null));
  });
  return initialization;
}

// null のときだけ、名前の利用を希望する人に許可ボタンを表示する。
export async function lineNickname(signal: AbortSignal, ask = false) {
  const client = await lineReady();
  if (!client || signal.aborted) return "";
  if (client.permission) {
    const { state } = await client.permission.query("profile");
    if (signal.aborted || state === "unavailable") return "";
    if (state === "prompt") {
      if (!ask) return null;
      await client.permission.requestAll();
      if (
        signal.aborted ||
        (await client.permission.query("profile")).state !== "granted"
      )
        return "";
    }
  }
  if (signal.aborted) return "";
  const token = client.getIDToken();
  if (!token) return "";
  const result = await fetch("/api/line/profile", {
    method: "POST",
    headers: { Authorization: "Bearer " + token },
    signal,
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    referrerPolicy: "no-referrer",
  });
  return result.status === 200 ? nickname((await result.json()).name) : "";
}

// 宛先はユーザーがその都度選ぶ。キャンセル後に別の共有画面を開いたり再送したりしない。
export async function shareOnLine(text: string) {
  if (current?.isApiAvailable("shareTargetPicker")) {
    // グループトークも選べるようにする。false では友だち1人に限定される。
    const result = await current.shareTargetPicker([{ type: "text", text }], {
      isMultiple: true,
    });
    return result?.status === "success" ? "sent" : "cancelled";
  }
  const url = shareUrl(text);
  if (url.length > 7500) return "copy";
  window.location.assign(url);
  return "opened";
}
