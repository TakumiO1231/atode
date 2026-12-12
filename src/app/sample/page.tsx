import { ReceiptText, ArrowRight, UsersRound } from "lucide-react";
import Link from "next/link";
import { Back } from "@/components/shell";
import { Settlement } from "@/components/settlement";
import { planTransfers } from "@/lib/calculation/transfers";
import { balances } from "@/lib/calculation/balance";

export const metadata = { title: "精算サンプル" };
const people = ["あおい", "れん", "ゆう"];
const entry = (memberId: string, yen: number) => ({ memberId, yen });
const example = [
  {
    payments: [entry(people[0], 12000)],
    allocations: people.map((id) => entry(id, 4000)),
  },
  {
    payments: [entry(people[1], 5000)],
    allocations: people.slice(0, 2).map((id) => entry(id, 2500)),
  },
];
export default function Sample() {
  const net = balances(example);
  const settlement = { net: Object.fromEntries(net), ...planTransfers(net) };
  const members = people.map((id, i) => ({
    id,
    display_name: id,
    seat: i + 1,
  }));
  return (
    <main className="detail">
      <Back />
      <section className="event-info">
        <span className="tag">サンプル</span>
        <h1>友だちと忘年会</h1>
        <p>3人が参加　·　会計 2件</p>
        <div className="amount">
          <span>会計合計</span>¥17,000
        </div>
      </section>
      <p className="hint sample-person">
        れんの立場で、二次会までの精算を確認できます。
      </p>
      <Settlement
        title="友だちと忘年会（サンプル）"
        me={people[1]}
        people={members}
        settlement={settlement}
      />
      <section className="panel section">
        <h2>
          <UsersRound />
          精算結果
        </h2>
        {[...net].map(([person, amount]) => (
          <div className="line" key={person}>
            <strong>
              {person}
              {person === people[1] ? "（自分）" : ""}
            </strong>
            <small>{amount > 0 ? "受け取り" : "支払い"}</small>
            <b>¥{Math.abs(amount).toLocaleString("ja-JP")}</b>
          </div>
        ))}
      </section>
      <section className="panel section">
        <h2>
          <ReceiptText />
          会計一覧
        </h2>
        {example.map(({ payments, allocations }, i) => (
          <div className="line" key={i}>
            <strong>
              {i === 0 ? "一次会" : "二次会"}・{allocations.length}人
            </strong>
            <small>{payments[0].memberId}が立替</small>
            <b>¥{payments[0].yen.toLocaleString("ja-JP")}</b>
          </div>
        ))}
        <p className="hint">
          ゆうは一次会だけに参加したので、負担は4,000円です。
        </p>
      </section>
      <Link href="/new" className="primary">
        自分のイベントを作る
        <ArrowRight />
      </Link>
    </main>
  );
}
