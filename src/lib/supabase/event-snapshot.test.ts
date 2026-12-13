import { createClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import { createLiveEventReader } from "./live-event";
import { readEventSnapshot } from "./event-snapshot";
import type { Database } from "./database.types";

function example() {
  const members: Array<{ id: string; left_at: string | null }> = [
    { id: "a", left_at: null },
    { id: "b", left_at: null },
  ];
  return {
    id: "example",
    created_at: "2026-01-01T00:00:00Z",
    version: 1,
    invite_paused: false,
    creator: [{ actor_member_id: "a" }],
    members,
    rounds: [
      {
        expenses: [
          {
            total_yen: 20,
            payments: [{ member_id: "a", yen: 20 }],
            allocations: [
              { member_id: "a", yen: 10 },
              { member_id: "b", yen: 10 },
            ],
          },
        ],
      },
    ],
  };
}

function clientWith(
  role: string | null,
  data: ReturnType<typeof example> | null,
  queries?: string[],
) {
  return createClient<Database>("https://example.invalid", "test-only", {
    accessToken: async () => "test-session",
    global: {
      fetch: async (input, init) => {
        const req = new Request(input, init);
        const url = new URL(req.url);
        if (req.headers.get("authorization") !== "Bearer test-session")
          return Response.json({}, { status: 401 });
        if (
          url.pathname === "/rest/v1/rpc/my_member_id" &&
          (await req.json()).p_event === "example"
        ) {
          return Response.json(role);
        }
        if (
          url.pathname === "/rest/v1/events" &&
          url.searchParams.get("id") === "eq.example"
        ) {
          const select = url.searchParams.get("select");
          if (select === "id,version,created_at") {
            queries?.push("scope");
            return Response.json(
              data
                ? [
                    {
                      id: data.id,
                      version: data.version,
                      created_at: data.created_at,
                    },
                  ]
                : [],
            );
          }
          if (
            !select?.includes("creator:audit_logs(actor_member_id)") ||
            !select.includes("invite_paused") ||
            url.searchParams.get("creator.action") !== "eq.event_created" ||
            url.searchParams.get("creator.limit") !== "1"
          )
            return Response.json({}, { status: 400 });
          queries?.push("detail");
          return Response.json(data ? [data] : []);
        }
        return Response.json({}, { status: 400 });
      },
    },
  });
}

test("参加者が違っても会計が同じなら共通の送金案を返す", async () => {
  const a = await readEventSnapshot(clientWith("a", example()), "example");
  const b = await readEventSnapshot(clientWith("b", example()), "example");
  expect(a?.me).toBe("a");
  expect(b?.me).toBe("b");
  expect(a?.settlement).toEqual({
    net: { a: 10, b: -10 },
    optimal: true,
    transfers: [{ from: "b", to: "a", yen: 10 }],
  });
  expect(b?.settlement).toEqual(a?.settlement);
});
test("会計取得をまとめても作成者と参加者を混同せず、停止状態を共有する", async () => {
  const read = createLiveEventReader();
  const data = { ...example(), invite_paused: true };
  const [guest, host] = await Promise.all([
    read(clientWith("b", data), "example"),
    read(clientWith("a", data), "example"),
  ]);
  expect(guest?.creator[0].actor_member_id).not.toBe(guest?.me);
  expect(host?.creator[0].actor_member_id).toBe(host?.me);
  expect(guest?.invite_paused).toBe(true);
  expect(host?.invite_paused).toBe(true);
});

test("非参加者、退出者、取得できないイベントには送金案を返さない", async () => {
  const past = example();
  past.members[0].left_at = "yesterday";
  for (const c of [
    clientWith(null, example()),
    clientWith("unknown", example()),
    clientWith("b", null),
  ]) {
    expect(await readEventSnapshot(c, "example")).toBeNull();
  }
  expect(await readEventSnapshot(clientWith("a", past), "example")).toBeNull();
});
test("会計額と立替合計、立替と負担、参加者のどれが不一致でも精算を止める", async () => {
  const data = example();
  const bill = data.rounds[0].expenses[0];
  bill.total_yen = 42;
  await expect(
    readEventSnapshot(clientWith("a", data), "example"),
  ).rejects.toThrow("incorrect_total");
  bill.total_yen = 20;
  bill.allocations[0].yen = 11;
  await expect(
    readEventSnapshot(clientWith("a", data), "example"),
  ).rejects.toThrow("立替額と負担額");
  bill.allocations[0] = { member_id: "unknown", yen: 10 };
  await expect(
    readEventSnapshot(clientWith("a", data), "example"),
  ).rejects.toThrow("unknown_member");
});

test("同時に開いても権限と本人を個別に確認し、完了後は共有しない", async () => {
  const read = createLiveEventReader();
  const queries: string[] = [];
  const shared = example();
  const [a, b, denied, missing, inactive] = await Promise.all([
    read(clientWith("a", shared, queries), "example"),
    read(clientWith("b", shared, queries), "example"),
    read(clientWith(null, shared, queries), "example"),
    read(clientWith("b", null, queries), "example"),
    read(clientWith("stranger", shared, queries), "example"),
  ]);
  expect(a?.me).toBe("a");
  expect(b?.me).toBe("b");
  expect(b?.settlement).toEqual(a?.settlement);
  expect([denied, missing, inactive]).toEqual([null, null, null]);
  expect(queries.filter((q) => q === "detail")).toHaveLength(1);
  expect(queries.filter((q) => q === "scope")).toHaveLength(4);
  await read(clientWith("b", shared, queries), "example");
  expect(queries.at(-1)).toBe("detail");
});

test("読み込み中に版か作成日時が異なる場合と、先行者が不参加の場合は再取得する", async () => {
  for (const source of [
    null,
    { ...example(), version: 2 },
    { ...example(), created_at: "earlier" },
  ]) {
    const read = createLiveEventReader();
    const queries: string[] = [];
    const [, actual] = await Promise.all([
      read(clientWith("a", source, queries), "example"),
      read(clientWith("b", example(), queries), "example"),
    ]);
    expect(actual).toMatchObject({
      version: 1,
      me: "b",
      created_at: example().created_at,
    });
    expect(queries.filter((q) => q === "detail")).toHaveLength(2);
  }
});
