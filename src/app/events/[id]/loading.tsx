import { Brand, Busy } from "@/components/shell";

export default function EventLoading() {
  return (
    <main className="detail">
      <div className="board-bar">
        <Brand />
      </div>
      <Busy />
    </main>
  );
}
