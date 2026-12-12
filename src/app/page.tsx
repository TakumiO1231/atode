import { balances } from "@/lib/calculation/balance";
import { ReceiptText } from "lucide-react";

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

export default function Home() {
  const net = balances(example);
  return (
    <main className="mx-auto max-w-lg px-6 py-12">
      <header className="mb-14 flex items-center justify-between">
        <span className="text-4xl font-black tracking-tighter">
          atode<span className="text-orange-600">.</span>
        </span>
        <span className="rounded-full border px-3 py-1 text-xs">
          開発用サンプル
        </span>
      </header>
      <h1 className="mb-5 text-2xl font-bold">忘年会の精算</h1>
      <section className="rounded-3xl bg-[#153f38] p-7 text-white">
        <h2 className="flex items-center gap-2 text-sm">
          <ReceiptText size={18} /> 会計合計
        </h2>
        <p className="my-3 text-4xl font-bold">
          ¥
          {example
            .flatMap((e) => e.payments)
            .reduce((sum, p) => sum + p.yen, 0)
            .toLocaleString("ja-JP")}
        </p>
        <p className="text-sm text-emerald-100">一次会 3人　／　二次会 2人</p>
      </section>
      <h2 className="mt-9 mb-3 font-bold">相殺後の金額</h2>
      <ul className="divide-y divide-stone-200 rounded-2xl bg-white px-5">
        {[...net].map(([id, n]) => (
          <li key={id} className="flex items-center gap-4 py-5">
            <span className="mr-auto font-bold">{id}</span>
            <span className="text-sm">
              {n > 0 ? "受け取り" : n < 0 ? "支払い" : "精算不要"}
            </span>
            <strong className="tabular-nums">
              ¥{Math.abs(n).toLocaleString("ja-JP")}
            </strong>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-xs text-stone-600">
        架空のデータを使っています。入力・保存・共有はできません。
      </p>
    </main>
  );
}
