import { Back } from "@/components/shell";
import { SampleEvent } from "@/components/sample-event";
import "../sample.css";

export const metadata = { title: "招待された人の画面を試す" };

export default function SampleJoin() {
  return (
    <main className="detail">
      <Back />
      <SampleEvent startAtInvite />
    </main>
  );
}
