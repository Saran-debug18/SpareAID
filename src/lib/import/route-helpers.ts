import type { NextResponse } from "next/server";
import { apiFailure, type ApiErrorCode } from "../http.ts";
import { requireSession, type SessionUser } from "../auth.ts";
import { handleRouteError } from "../route-error.ts";
import { ImportApiError } from "./errors.ts";
import { ImportFileError } from "./parse-spreadsheet.ts";

export type ImportHolderUser = SessionUser & {
  holderId: string;
  holder: { id: string; code: string; name: string; active: boolean };
};

type HolderGuard =
  | { ok: true; user: ImportHolderUser }
  | { ok: false; response: NextResponse };

/** Only an authenticated HOLDER with a linked holder may use import routes. */
export async function requireImportHolder(): Promise<HolderGuard> {
  const auth = await requireSession();
  if (!auth.ok) return auth;
  const user = auth.user;

  if (user.role !== "HOLDER") {
    return {
      ok: false,
      response: apiFailure(
        403,
        "FORBIDDEN",
        "Only a holder account can import or review inventory.",
      ),
    };
  }
  if (!user.holderId || !user.holder) {
    return {
      ok: false,
      response: apiFailure(
        403,
        "FORBIDDEN",
        "This holder account has no holder linked. Ask an administrator to link it.",
      ),
    };
  }
  return { ok: true, user: user as ImportHolderUser };
}

export function importErrorResponse(error: unknown): NextResponse {
  if (error instanceof ImportApiError) {
    return apiFailure(error.status, error.code, error.message, error.details);
  }
  if (error instanceof ImportFileError) {
    let code: ApiErrorCode = "VALIDATION_ERROR";
    if (error.code === "UNSUPPORTED_TYPE" || error.code === "INVALID_MIME") {
      code = "UNSUPPORTED_MEDIA_TYPE";
    } else if (error.code === "TOO_LARGE") {
      code = "PAYLOAD_TOO_LARGE";
    }
    return apiFailure(error.status, code, error.message);
  }
  return handleRouteError(error);
}
