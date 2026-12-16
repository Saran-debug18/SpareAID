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

export async function readJsonBody(
  request: Request,
  options: { maxBytes?: number } = {},
): Promise<JsonBodyResult> {
  const maxBytes = options.maxBytes;
  if (maxBytes !== undefined) {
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
  }

  try {
    const text = await request.text();
    if (maxBytes !== undefined && Buffer.byteLength(text, "utf8") > maxBytes) {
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
