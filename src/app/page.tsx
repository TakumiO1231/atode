import { OpenInLine } from "@/components/line-actions";
import { Header } from "@/components/shell";
import Link from "next/link";
import { Plus } from "lucide-react";
import { MyEvents } from "@/components/my-events";
import { Mascots } from "@/components/mascots";
export default function Home() {
  return (
    <>
      <Header />
      <main className="container-main home">
        <section className="hero">
          <div className="hero-text">
            <h1>
              割り勘は、
              <br />
              <em>あとで</em>いい。
            </h1>
            <p>飲み会や旅行の立て替えをまとめて精算。</p>
          </div>
          <Mascots />
          <Link href="/new" className="primary start">
            <Plus size={22} strokeWidth={2.5} />
            イベントを作る
          </Link>
        </section>
        <OpenInLine />
        <MyEvents />
      </main>
    </>
  );
}
