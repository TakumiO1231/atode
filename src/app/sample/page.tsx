import { Back } from "@/components/shell";
import { SampleEvent } from "@/components/sample-event";
import "./sample.css";

export const metadata = { title: "みんなで割り勘を試す" };

export default function Sample() {
  return (
    <main className="detail">
      <Back />
      <SampleEvent />
    </main>
  );
}
