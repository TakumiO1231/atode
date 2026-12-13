import type { EventDetails } from "./events";

export function nextRoundName(count: number) {
  return (
    ["一次会", "二次会", "三次会", "四次会", "五次会"][count] ??
    count + 1 + "次会"
  );
}

export function continuingMembers(event: EventDetails) {
  const latest = event.rounds.at(-1);
  return event.members
    .filter((m) => latest?.people.some((p) => p.id === m.id))
    .map((m) => m.id);
}

// 同じ会に何件も登録できる。空欄なら、その会の中で見分けられる名前を付ける。
export function billName(name: string, titles: string[], currentIndex = -1) {
  let n = currentIndex < 0 ? titles.length + 1 : currentIndex + 1;
  while (
    titles.some(
      (title, i) => i !== currentIndex && title === name + " " + n + "件目",
    )
  )
    n++;
  return name + " " + n + "件目";
}
