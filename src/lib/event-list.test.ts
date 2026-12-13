import { createClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import type { Database } from "./supabase/database.types";
import {
  eventList,
  personalAmount,
  readSummaries,
  summariesUnchanged,
  type EventSummary,
  type EventListOptions,
} from "./event-list";

function item(
  id: string,
  title: string,
  closed: boolean,
  date: string,
): EventSummary {
  return {
    id,
    title,
    closed,
    created_at: "2026-01-01T00:00:00.000123Z",
    activity_at: date,
    member_count: 3,
    bill_count: 2,
    total_yen: 17000,
    my_net_yen: 5500,
  };
}
const initial: EventListOptions = {
  filter: "all",
  query: "",
  oldestFirst: false,
};
const examples = [
  item("b", "忘年会", true, "2026-12-11T21:00:00+09:00"),
  item("a", "忘年会", false, "2026-12-12T11:00:00Z"),
  item("d", "Ｂａｒ　ティー＆珈琲", true, "2026-12-11T13:00:00Z"),
  item("c", "旅行 %_ 会", false, "2026-10-31T15:00:00Z"),
];

test("更新または終了した日時で並べ、同名でも別々に残す。元の配列は変更しない", () => {
  const ids = (oldestFirst: boolean) =>
    eventList(examples, { ...initial, oldestFirst }).sorted.map((x) => x.id);
  expect(ids(false)).toEqual(["a", "d", "b", "c"]);
  expect(ids(true)).toEqual(["c", "b", "d", "a"]);
  expect(examples.map((x) => x.id)).toEqual(["b", "a", "d", "c"]);
});

test("絞り込みと検索を同時に使える。件数は検索結果を状態別に示す", () => {
  const opts = { ...initial, query: " 忘 年会 " };
  expect(eventList(examples, { ...opts, filter: "closed" })).toEqual({
    counts: { all: 2, active: 1, closed: 1 },
    sorted: [examples[0]],
  });
  expect(eventList(examples, { ...opts, filter: "active" }).sorted).toEqual([
    examples[1],
  ]);
  expect(
    eventList(examples, { ...opts, query: "ないイベント" }).counts,
  ).toEqual({ all: 0, active: 0, closed: 0 });
});

test("空白、全角・半角、大小文字、かなの違いをそろえる。記号は文字として扱う", () => {
  for (const query of ["barﾃｨｰ", "ＢＡＲ てぃー", "ティー&"]) {
    expect(eventList(examples, { ...initial, query }).sorted).toEqual([
      examples[2],
    ]);
  }
  expect(eventList(examples, { ...initial, query: "%_" }).sorted).toEqual([
    examples[3],
  ]);
});

test("会計なし、相殺、支払い、受け取りを区別する", () => {
  const e = examples[0];
  expect(
    personalAmount({ ...e, bill_count: 0, total_yen: 0, my_net_yen: 0 }).label,
  ).toBe("会計なし");
  expect(personalAmount({ ...e, my_net_yen: 0 }).label).toBe("精算不要");
  expect(personalAmount({ ...e, my_net_yen: -500 }).label).toBe("支払い");
  expect(personalAmount(e).label).toBe("受け取り");
});

function client(fetch: typeof globalThis.fetch) {
  return createClient<Database>("https://example.invalid", "test-only", {
    accessToken: async () => "test",
    global: { fetch },
  });
}

test("次のページは100件目の作成時刻とIDから取り、101件目を二重に表示しない", async () => {
  const data = Array.from({ length: 103 }, (_, i) => ({
    ...examples[0],
    id: String(103 - i),
  }));
  let calls = 0;
  const db = client(async (input, init) => {
    const req = new Request(input, init);
    expect(new URL(req.url).pathname).toBe("/rest/v1/rpc/my_event_summaries");
    expect(req.method).toBe("POST");
    const body = await req.json();
    if (++calls === 1) {
      expect(body).toEqual({});
      return Response.json(data.slice(0, 101));
    }
    expect(body).toEqual({
      p_before_created: data[99].created_at,
      p_before_id: data[99].id,
    });
    return Response.json(data.slice(100));
  });
  expect(await readSummaries(db)).toEqual(data);
  expect(calls).toBe(2);
});
test("不正な金額や通信エラーを空の一覧と混同しない", async () => {
  const e = examples[0];
  for (const my_net_yen of [null, 0.1, e.total_yen + 1]) {
    await expect(
      readSummaries(client(async () => Response.json([{ ...e, my_net_yen }]))),
    ).rejects.toThrow("invalid_event_summary");
  }
  await expect(
    readSummaries(
      client(async () => Response.json({ message: "denied" }, { status: 403 })),
    ),
  ).rejects.toBeDefined();
});

test("一覧の再接続は各イベントの最新時刻だけで照合する", async () => {
  const signal = new AbortController().signal;
  const rows = examples.map((item) => ({
    id: item.id,
    closed_at: item.closed ? item.activity_at : null,
    audit_logs: [{ created_at: item.activity_at }],
  }));
  let params: URLSearchParams | undefined;
  const db = client(async (input, init) => {
    params = new URL(new Request(input, init).url).searchParams;
    return Response.json(rows);
  });
  expect(await summariesUnchanged(db, examples, signal)).toBe(true);
  expect(params?.get("select")).toBe("id,closed_at,audit_logs(created_at)");
  expect(params?.get("audit_logs.order")).toBe("created_at.desc");
  expect(params?.get("audit_logs.limit")).toBe("1");
  rows[1].audit_logs[0].created_at = "2026-12-13T16:00:01.000001Z";
  expect(await summariesUnchanged(db, examples, signal)).toBe(false);
  rows.pop();
  expect(await summariesUnchanged(db, examples, signal)).toBe(false);
  expect(
    await summariesUnchanged(
      client(async () => new Response(null, { status: 403 })),
      examples,
      signal,
    ),
  ).toBe(false);
});
