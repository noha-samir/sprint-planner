import { auth } from "@/auth";
import { clientIpFromRequest, consumeSharedRateLimit } from "@/lib/security/rateLimit";
import { isCrossSiteWrite } from "@/lib/security/sameOrigin";
import { safeCallbackUrl } from "@/lib/ui/safeCallbackUrl";

export default auth(async (req) => {
  const path = req.nextUrl.pathname;

  // CSRF defence in depth: API writes from a browser must come from this site.
  if (path.startsWith("/api/")) {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
    if (isCrossSiteWrite(req.method, host, req.headers.get("origin"), req.headers.get("sec-fetch-site"))) {
      return Response.json({ error: "Cross-site request blocked.", code: "FORBIDDEN" }, { status: 403 });
    }
  }

  if (path.startsWith("/api/auth")) {
    if (req.method === "POST") {
      const ip = clientIpFromRequest(req);
      const limited = await consumeSharedRateLimit(`auth-post:${ip}`, 30, 60_000);
      if (!limited.ok) {
        return Response.json(
          { error: "Too many authentication attempts. Try again later.", code: "RATE_LIMITED" },
          {
            status: 429,
            headers: { "Retry-After": String(limited.retryAfterSec) },
          },
        );
      }
    }
    return;
  }

  if (path === "/login") {
    const target = req.auth ? "/" : "/sign-in";
    return Response.redirect(new URL(target, req.url));
  }
  if (path === "/sign-in") {
    return;
  }

  const revoked = (req.auth as { error?: string } | null)?.error === "SessionRevoked";
  const role = (req.auth as { user?: { role?: string } } | null)?.user?.role;
  const missingRole = Boolean(req.auth && !revoked && !role);
  if (!req.auth || revoked || missingRole) {
    if (path.startsWith("/api/")) {
      return Response.json(
        { error: revoked || missingRole ? "Session revoked" : "Unauthorized", code: "UNAUTHENTICATED" },
        { status: 401 },
      );
    }
    const url = new URL("/sign-in", req.url);
    url.searchParams.set("callbackUrl", safeCallbackUrl(path, "/"));
    return Response.redirect(url);
  }
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
