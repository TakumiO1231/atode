import { createClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import { readEventSnapshot } from "./event-snapshot";
import type { Database } from "./database.types";

function example() {
  const members: Array<{ id: string; left_at: string | null }> = [
    { id: "a", left_at: null },
    { id: "b", left_at: null },
  ];
  return {
    id: "example",
    version: 1,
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
