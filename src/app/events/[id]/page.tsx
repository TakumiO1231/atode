import { EventView } from "@/components/event-view";
export const preferredRegion = "hnd1";

export const metadata = { title: "イベント詳細" };
export default async function EventPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <main className="detail">
      <EventView key={id} id={id} />
    </main>
  );
}
