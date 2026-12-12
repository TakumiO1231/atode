import { createBrowserClient } from "../src/lib/supabase/client.ts";

const client = createBrowserClient();
const settings = await fetch(
  new URL("/auth/v1/settings", process.env.NEXT_PUBLIC_SUPABASE_URL),
  {
    headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY },
    signal: AbortSignal.timeout(15000),
  },
);
if (!settings.ok) {
  throw new Error(`Supabase Auth の接続に失敗しました (HTTP ${settings.status})`);
}

const { external, disable_signup } = await settings.json();
if (!external?.anonymous_users || disable_signup) {
  throw new Error("匿名サインインの設定を確認してください");
}

// SQL の権限不足 (42501) と、接続失敗やテーブルの未作成を区別する。
const { status, error } = await client
  .from("events")
  .select("id")
  .limit(1)
  .abortSignal(AbortSignal.timeout(15000));
if (status !== 401 || error?.code !== "42501") {
  throw new Error(
    `未認証アクセスの拒否を確認できませんでした (HTTP ${status}, ${error?.code ?? "応答あり"})`,
  );
}
console.log("匿名サインインが有効です。未認証のイベント閲覧は拒否されました。");
