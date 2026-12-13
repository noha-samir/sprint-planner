"use client";

/** Delivery report page. */
import { useEffect } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { DeliveryReportView } from "@/components/delivery/DeliveryReportView";
import { sessionCapabilities } from "@/lib/access/control";
import { usePlannerStore } from "@/store/usePlannerStore";

/** Shows the delivery report, or sends the user home when they may not see it. */
export default function DeliveryPage() {
  const router = useRouter();
  const { data: session, status } = useSession();
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const canAccessDelivery = Boolean(sessionCapabilities(session, activeSquadId)?.canAccessDelivery);

  useEffect(() => {
    if (status === "loading") return;
    if (!canAccessDelivery) {
      router.replace("/");
    }
  }, [canAccessDelivery, router, status]);

  if (status === "loading" || !canAccessDelivery) {
    return (
      <main className="mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 items-center justify-center">
        <p className="text-sm text-slate-500">Loading…</p>
      </main>
    );
  }

  return <DeliveryReportView />;
}
