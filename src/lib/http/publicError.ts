/**
 * An error whose message is written for the person using the app and is safe to return
 * from an API route. Anything else (database, network, bugs) stays in the server log.
 * Kept free of server-only imports so shared code (also bundled for the browser) can throw it.
 */
export class PublicError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "PublicError";
    this.status = status;
  }
}
