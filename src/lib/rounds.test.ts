import { expect, test } from "vitest";
import { billName, continuingMembers, nextRoundName } from "./rounds";
import { eventDetails } from "./events";
import { addSampleRound, joinSample, sampleEvent } from "./sample-event";
import { settleBills } from "./supabase/event-snapshot";

test("空欄の会計名は会ごとの件数で決まり、編集や同名の手入力で重複しない", () => {
  expect(nextRoundName(1)).toBe("二次会");
  expect(billName("二次会", [])).toBe("二次会 1件目");
  expect(billName("一次会", ["夕食"])).toBe("一次会 2件目");
  expect(billName("一次会", ["一次会 2件目"])).toBe("一次会 3件目");
  expect(billName("一次会", ["一次会 1件目", "タクシー"], 0)).toBe(
    "一次会 1件目",
  );
  expect(billName("旅".repeat(40), Array(49).fill("宿泊費"))).toHaveLength(45);
});

test("途中で参加した人を次の会に引き継ぎ、帰った人の負担は過去分だけにする", () => {
  const data = joinSample(sampleEvent(), "さくら");
  const me = data.members[3].id;
  const settlement = settleBills(
    data.members,
    data.rounds.flatMap((r) => r.expenses),
  );
  const event = eventDetails({ ...data, settlement, me });
  const ids = continuingMembers(event);
  expect(ids).toEqual([data.members[0].id, data.members[1].id, me]);
  const members = [ids[0], me];
  const next = addSampleRound(data, "三次会", members, {
    id: "night",
    title: "三次会 1件目",
    total_yen: 6000,
    rounding_unit: 1,
    rounding_mode: "nearest",
    remainder_member_id: null,
    entries: members.map((member_id) => ({
      member_id,
      paid: member_id === me ? 6000 : 0,
      fixed_yen: 0,
      weight: 1,
      yen: 3000,
    })),
  });
  expect(next.version).toBe(data.version + 2);
  expect(next.rounds[2].round_members.map((m) => m.member_id)).toEqual(members);
  expect(next.rounds[2].expenses).toHaveLength(1);
  const { net } = settleBills(
    next.members,
    next.rounds.flatMap((r) => r.expenses),
  );
  expect(net[me]).toBe(3000);
  expect(net[ids[1]]).toBe(settlement.net[ids[1]]);
  expect(data.rounds).toHaveLength(2);
});
