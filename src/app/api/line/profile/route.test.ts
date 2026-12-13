import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const token = "header.payload.signature";
const channel = "12345";
const claims = {
  iss: "https://access.line.me",
  aud: channel,
  exp: Math.ceil(Date.now() / 1000) + 300,
  name: " あお ",
  sub: "not-returned",
  picture: "https://example.org/photo",
};
const verify = vi.fn<typeof fetch>();

function request(value = token, site = "same-origin") {
  return new Request("https://app.example/api/line/profile", {
    method: "POST",
    headers: { Authorization: "Bearer " + value, "Sec-Fetch-Site": site },
  });
}

beforeEach(() => {
  vi.stubEnv("LINE_CHANNEL_ID", channel);
  vi.stubGlobal("fetch", verify);
});

afterEach(() => {
  verify.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("IDトークンを検証し、名前だけをキャッシュしないレスポンスで返す", async () => {
  verify.mockResolvedValueOnce(Response.json(claims));
  const res = await POST(request());
  expect(verify).toHaveBeenCalledTimes(1);
  const [url, options] = verify.mock.calls[0];
  expect(url).toBe("https://api.line.me/oauth2/v2.1/verify");
  expect(options).toMatchObject({
    method: "POST",
    cache: "no-store",
    redirect: "error",
  });
  expect(String(options?.body)).toBe(
    "id_token=" + token + "&client_id=" + channel,
  );
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect(await res.json()).toEqual({ name: "あお" });
});

it("設定がない場合や不正なリクエストではLINEに問い合わせない", async () => {
  expect((await POST(request("bad"))).status).toBe(401);
  expect((await POST(request(token, "cross-site"))).status).toBe(403);
  vi.stubEnv("LINE_CHANNEL_ID", "");
  expect((await POST(request())).status).toBe(404);
  expect(verify).not.toHaveBeenCalled();
});

it.each([
  { aud: "54321" },
  { iss: "https://example.org" },
  { exp: 0 },
  { exp: "9999999999" },
])("検証条件を満たさない場合は拒否する %j", async (invalid) => {
  verify.mockResolvedValueOnce(Response.json({ ...claims, ...invalid }));
  const res = await POST(request());
  expect(res.status).toBe(401);
  expect(await res.text()).toBe("");
});

it("名前の取得に同意していないときや検証失敗時には情報を返さない", async () => {
  verify
    .mockResolvedValueOnce(Response.json({ ...claims, name: undefined }))
    .mockResolvedValueOnce(new Response("invalid token", { status: 400 }))
    .mockRejectedValueOnce(new Error("timeout"));
  for (const status of [204, 401, 503]) {
    const res = await POST(request());
    expect(res.status).toBe(status);
    expect(await res.text()).toBe("");
    expect(res.headers.get("cache-control")).toContain("no-store");
  }
});
