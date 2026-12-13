"use client";

/** Old /config address. Sends the user to the Sprint tab of the Squad page. */
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Redirects to /squad?tab=sprint. */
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
