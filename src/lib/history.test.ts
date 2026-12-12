import { createClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import type { Database } from "./supabase/database.types";
import { historyPage, historyTime, readChanges } from "./history";

test("古い要約だけの履歴も表示可能で、同じ値や不正な差分は表示しない", () => {
  expect(readChanges(null)).toEqual([]);
  expect(readChanges({})).toEqual([]);
  const edit = { label: "合計金額", before: "1,000円", after: "1,500円" };
  const add = { label: "会計名", before: null, after: "昼食" };
  const clear = { label: "グループ", before: "学生", after: null };
  expect(
    readChanges([
      null,
      [],
      {},
      edit,
      add,
      clear,
      { label: "対象者", before: "A", after: "A" },
      { label: "合計金額", before: true, after: 21 },
    ]),
  ).toEqual([edit, add, clear]);
});
test("操作時刻は端末の地域に関係なく日本時間で表示", () => {
  expect(historyTime("2025-12-31T15:01:00Z")).toBe("2026/01/01 00:01");
});
test("新しい操作が増えても、対象イベントの古い履歴を重複なく20件ずつ取得する", async () => {
  const calls: URL[] = [];
  let newest = 27;
  const client = createClient<Database>(
    "https://example.invalid",
    "test-only",
    {
      accessToken: async () => "test-user",
      global: {
        fetch: async (input, init) => {
          const req = new Request(input, init);
          const url = new URL(req.url);
          calls.push(url);
          const params = url.searchParams;
          const ceiling = Number(params.get("entry_no")?.slice(3) ?? Infinity);
          const rows = Array.from({ length: newest }, (_, index) => ({
            entry_no: newest - index,
            changes: [],
          }));
          return Response.json(
            rows
              .filter((x) => x.entry_no < ceiling)
              .slice(0, Number(params.get("limit"))),
          );
        },
      },
    },
  );
  const first = await historyPage(client, "trip");
  expect(first.items).toHaveLength(20);
  expect(first.more).toBe(true);
  newest++;
  const next = await historyPage(client, "trip", first.items.at(-1)?.entry_no);
  expect(next.more).toBe(false);
  expect([...first.items, ...next.items].map((t) => t.entry_no)).toEqual(
    Array.from({ length: 27 }, (_, i) => 27 - i),
  );
  expect(calls).toHaveLength(2);
  for (const url of calls) {
    expect(url.pathname).toBe("/rest/v1/audit_logs");
    expect(url.searchParams.get("event_id")).toBe("eq.trip");
    expect(url.searchParams.get("order")).toBe("entry_no.desc");
  }
  expect(calls[1].searchParams.get("entry_no")).toBe("lt.8");
});
