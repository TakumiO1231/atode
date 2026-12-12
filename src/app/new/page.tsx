import { Back } from "@/components/shell";
import { EventForm } from "@/components/event-form";
export const metadata = { title: "イベントを作る" };
export default function NewEvent() {
  return (
    <main className="narrow">
      <Back />
      <EventForm />
    </main>
  );
}
