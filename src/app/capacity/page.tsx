"use client";

/** Capacity page: the open squad's sprint hours per person (reserved, days off, Jira) and what is left. */
import { useSession } from "next-auth/react";
import { CapacityView } from "@/components/capacity/CapacityView";

/** Shows the Capacity page once the session has loaded. */
export default function CapacityPage() {
  const { status } = useSession();
  if (status === "loading") {
    return (
      <main className="mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 items-center justify-center">
        <p className="text-sm text-slate-500">Loading…</p>
      </main>
    );
  }
  return <CapacityView />;
}
