"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function ConfigRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/squad?tab=sprint");
  }, [router]);
  return (
    <main className="mx-auto flex min-h-0 w-full flex-1 items-center justify-center">
      <p className="text-sm text-slate-500">Opening Squad…</p>
    </main>
  );
}
