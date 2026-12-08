"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function ResourcesRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    const tab = window.location.hash === "#jira-connection" ? "jira" : "people";
    router.replace(tab === "people" ? "/squad" : "/squad?tab=jira");
  }, [router]);
  return (
    <main className="mx-auto flex min-h-0 w-full flex-1 items-center justify-center">
      <p className="text-sm text-slate-500">Opening Squad…</p>
    </main>
  );
}
