import { timingSafeEqual } from "node:crypto";
import { apiFailure } from "./http";

/**
 * Guard for administrative writes.
 *
 * Authentication is not implemented in this milestone, so administrative routes
 * must not be open to the public. They require a shared token in the
 * `x-admin-token` header, compared in constant time with `ADMIN_TOKEN` from the
 * server environment. When the variable is unset, the route stays closed with
 * 503 instead of falling open.
 *
 * This is not a user identity and it is not a replacement for a session. It
 * only keeps an administrative operation off the public internet.
 */
export const MIN_ADMIN_TOKEN_LENGTH = 16;

export function requireAdminToken(request: Request) {
  const expected = process.env.ADMIN_TOKEN;

  if (!expected || expected.length < MIN_ADMIN_TOKEN_LENGTH) {
    return apiFailure(
      503,
      "SERVICE_UNAVAILABLE",
      `Administrative writes are disabled. Set ADMIN_TOKEN (${MIN_ADMIN_TOKEN_LENGTH} or more characters) in the server environment and restart.`,
    );
  }

  const provided = request.headers.get("x-admin-token");
  if (!provided || !sameToken(provided, expected)) {
    return apiFailure(
      401,
      "UNAUTHORIZED",
      "A valid admin token is required for this operation.",
    );
  }

  return null;
}

function sameToken(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
