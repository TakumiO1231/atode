"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Brand, Busy, Problem } from "@/components/shell";
import { InvitePanel } from "@/components/recovery";
import { lineReady } from "@/lib/line/client";
import { checkInvite, explain } from "@/lib/events";

export default function Join() {
  const router = useRouter();
  const [invite, setInvite] =
    useState<Awaited<ReturnType<typeof checkInvite>>>();
  const [error, setError] = useState("");
  useEffect(() => {
    let current = 0;
    function load() {
      const sequence = ++current;
      setInvite(undefined);
      setError("");
      // LIFF がリダイレクト先のフラグメントを復元してから招待を確認する。
      lineReady()
        .then(() =>
          sequence === current
            ? checkInvite(window.location.hash.slice(1))
            : undefined,
        )
        .then((info) => {
          if (!info || sequence !== current) return;
          if (info.joinedId) router.replace("/events/" + info.joinedId);
          else setInvite(info);
        })
        .catch((err) => {
          if (sequence === current) setError(explain(err));
        });
    }
    load();
    window.addEventListener("hashchange", load);
    return () => {
      current++;
      window.removeEventListener("hashchange", load);
    };
  }, [router]);
  return (
    <main className="narrow join-screen">
      <Brand />
      {error ? (
        <Problem message={error} retry={() => location.reload()} />
      ) : invite ? (
        <InvitePanel key={invite.code} invite={invite} />
      ) : (
        <Busy />
      )}
    </main>
  );
}
