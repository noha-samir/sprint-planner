/** Root layout for every page. */
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { cookies } from "next/headers";
import { AppShell } from "@/components/layout/AppShell";
import { AppProviders } from "@/components/providers/AppProviders";
import { PlannerServerSync } from "@/components/sync/PlannerServerSync";
import { COLOR_SCHEME_CLASS, COLOR_SCHEME_COOKIE } from "@/lib/ui/colorScheme";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Sprint Planner",
  description: "Parallel FE/BE/QC sprint scheduling",
};

/** Sets the fonts and the dark class from the color scheme cookie, then wraps pages in the providers, server sync and app shell. */
export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const scheme = (await cookies()).get(COLOR_SCHEME_COOKIE)?.value;
  const dark = scheme === "dark";
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-dvh min-h-0 antialiased${dark ? ` ${COLOR_SCHEME_CLASS}` : ""}`}
      suppressHydrationWarning
    >
      <body className="h-dvh min-h-0 overflow-hidden">
        <AppProviders>
          <PlannerServerSync />
          <AppShell>{children}</AppShell>
        </AppProviders>
      </body>
    </html>
  );
}
