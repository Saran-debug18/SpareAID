import { NextResponse } from "next/server";

/**
 * Shared JSON response shape:
 *   success: { data: T,    error: null, meta: object | null }
 *   failure: { data: null, error: { code, message, details }, meta: object | null }
 *
 * Clients can branch on `error` alone. HTTP status codes stay meaningful.
 */

export type ApiErrorCode =
  | "INVALID_JSON"
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL_ERROR";

export type ApiMeta = Record<string, unknown> | null;

export function apiSuccess<T>(
  data: T,
  options: {
    status?: number;
    meta?: Record<string, unknown> | null;
    headers?: HeadersInit;
  } = {},
): NextResponse {
  return NextResponse.json(
    { data, error: null, meta: options.meta ?? null },
    { status: options.status ?? 200, headers: options.headers },
  );
}

export function apiFailure(
  status: number,
  code: ApiErrorCode,
  message: string,
  details: unknown = null,
  meta: ApiMeta = null,
): NextResponse {
  return NextResponse.json(
    { data: null, error: { code, message, details }, meta },
    { status },
  );
}

type JsonBodyResult =
  | { ok: true; body: unknown }
  | { ok: false; response: NextResponse };

const DEFAULT_MAX_JSON_BYTES = 64 * 1024;

function expectedOriginForRequest(request: Request): string | null {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host")?.trim();
  if (!host) return null;
  const protoHeader = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (protoHeader === "http" || protoHeader === "https") {
    return `${protoHeader}://${host}`.toLowerCase();
  }
  try {
    const reqUrl = new URL(request.url);
    return `${reqUrl.protocol}//${host}`.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * CSRF defense-in-depth for cookie-authenticated state-changing requests.
 * Rejects cross-origin browser requests when Origin or Referer is present and
 * does not match the application's host origin.
 */
export function verifySameOriginCookieWrite(request: Request): NextResponse | null {
  const originHeader = request.headers.get("origin")?.trim();
  const refererHeader = request.headers.get("referer")?.trim();
  if (!originHeader && !refererHeader) {
    return null;
  }

  const expectedOrigin = expectedOriginForRequest(request);
  if (!expectedOrigin) return null;

  if (originHeader) {
    try {
      const origin = new URL(originHeader).origin.toLowerCase();
      if (origin !== expectedOrigin) {
        return apiFailure(403, "FORBIDDEN", "Cross-origin write request rejected.");
      }
      return null;
    } catch {
      return apiFailure(403, "FORBIDDEN", "Invalid Origin header.");
    }
  }

  if (refererHeader) {
    try {
      const refererOrigin = new URL(refererHeader).origin.toLowerCase();
      if (refererOrigin !== expectedOrigin) {
        return apiFailure(403, "FORBIDDEN", "Cross-origin referer rejected.");
      }
    } catch {
      return apiFailure(403, "FORBIDDEN", "Invalid Referer header.");
    }
  }

  return null;
}

export async function readJsonBody(
  request: Request,
  options: { maxBytes?: number; checkOrigin?: boolean } = {},
): Promise<JsonBodyResult> {
  if (options.checkOrigin !== false) {
    const csrfError = verifySameOriginCookieWrite(request);
    if (csrfError) return { ok: false, response: csrfError };
  }

  const contentType = request.headers.get("content-type")?.trim().toLowerCase() ?? "";
  if (contentType && !contentType.includes("application/json") && !contentType.includes("+json")) {
    return {
      ok: false,
      response: apiFailure(
        415,
        "UNSUPPORTED_MEDIA_TYPE",
        "Send JSON payloads with Content-Type: application/json.",
      ),
    };
  }

  const maxBytes = options.maxBytes ?? DEFAULT_MAX_JSON_BYTES;
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    return {
      ok: false,
      response: apiFailure(
        413,
        "PAYLOAD_TOO_LARGE",
        "The request body is too large.",
      ),
    };
  }

  try {
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      return {
        ok: false,
        response: apiFailure(
          413,
          "PAYLOAD_TOO_LARGE",
          "The request body is too large.",
        ),
      };
    }
    return { ok: true, body: text.length > 0 ? JSON.parse(text) : null };
  } catch {
    return {
      ok: false,
      response: apiFailure(
        400,
        "INVALID_JSON",
        "The request body must be valid JSON.",
      ),
    };
  }
}
