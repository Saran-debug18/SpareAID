import { timingSafeEqual } from "node:crypto";
import { apiFailure } from "./http.ts";
import { requireSession } from "./auth.ts";

/**
 * Guard for administrative operations (holder registration and account-role
 * assignment).
 *
 * Two ways are accepted:
 *   1. The shared ADMIN_TOKEN in `x-admin-token`, compared in constant time.
 *      It is not a user identity and grants nothing except these admin routes.
 *   2. An authenticated session whose SpareAid role is ADMIN.
 *
 * The route stays closed when neither is configured. An authenticated
 * non-admin always receives 403.
 */
export const MIN_ADMIN_TOKEN_LENGTH = 16;

function configuredToken(): string | null {
  const expected = process.env.ADMIN_TOKEN;
  if (!expected || expected.length < MIN_ADMIN_TOKEN_LENGTH) return null;
  return expected;
}

function sameToken(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export type AdminActor =
  | { ok: true; actorId: string | null; via: "token" | "session" }
  | { ok: false; response: ReturnType<typeof apiFailure> };

export async function requireAdmin(request: Request): Promise<AdminActor> {
  const expected = configuredToken();
  const provided = request.headers.get("x-admin-token");

  if (expected && provided && sameToken(provided, expected)) {
    return { ok: true, actorId: null, via: "token" };
  }

  const session = await requireSession();
  if (session.ok) {
    if (session.user.role === "ADMIN") {
      return { ok: true, actorId: session.user.id, via: "session" };
    }
    return {
      ok: false,
      response: apiFailure(
        403,
        "FORBIDDEN",
        "Administrator access is required for this operation.",
      ),
    };
  }

  if (!expected) {
    return {
      ok: false,
      response: apiFailure(
        503,
        "SERVICE_UNAVAILABLE",
        `Administrative writes are disabled. Set ADMIN_TOKEN (${MIN_ADMIN_TOKEN_LENGTH} or more characters) in the server environment and restart.`,
      ),
    };
  }

  if (session.response.status === 401) {
    return {
      ok: false,
      response: apiFailure(
        401,
        "UNAUTHORIZED",
        "A valid admin token or an administrator session is required for this operation.",
      ),
    };
  }

  return { ok: false, response: session.response };
}

/** Backwards-compatible token-only check for callers that only accept a token. */
export function requireAdminToken(request: Request) {
  const expected = configuredToken();

  if (!expected) {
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
