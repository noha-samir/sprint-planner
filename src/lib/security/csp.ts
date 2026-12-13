/**
 * Content Security Policy for pages, built per request with a fresh nonce (set in `src/proxy.ts`).
 * Next.js reads the nonce from the request's CSP header and adds it to its own scripts, so only
 * scripts this app rendered can run ('strict-dynamic' lets them load their chunks).
 * Styles keep 'unsafe-inline' because React `style={{...}}` attributes cannot carry a nonce.
 * The browser only talks to this site, so connect-src and img-src are 'self'.
 */

/**
 * A new random nonce (base64 of 16 random bytes).
 */
export const createNonce = (): string => {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
};

/**
 * The CSP header value for one page response.
 * @param nonce - Fresh per-request nonce.
 * @param isDev - Development adds 'unsafe-eval' (React uses eval for dev error stacks only).
 */
export const buildContentSecurityPolicy = (nonce: string, isDev: boolean): string =>
  [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
