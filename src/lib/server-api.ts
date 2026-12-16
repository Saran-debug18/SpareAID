import { headers } from "next/headers";

/**
 * Server-side fetch of this app's own API.
 *
 * Pages read through the API route instead of the service, so the browser and
 * the server see the same response shape. When the API fails, the page shows
 * the error. It never falls back to demo data.
 */

export type ApiResult<T> =
  | { ok: true; data: T; meta: Record<string, unknown> | null }
  | { ok: false; status: number; code: string; message: string };

export async function fetchApi<T>(
  path: string,
  init: RequestInit = {},
): Promise<ApiResult<T>> {
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host");
  const protocol = headerList.get("x-forwarded-proto") ?? "http";
  const cookie = headerList.get("cookie");

  if (!host) {
    return {
      ok: false,
      status: 500,
      code: "INTERNAL_ERROR",
      message: "The server could not determine its own address.",
    };
  }

  try {
    const response = await fetch(`${protocol}://${host}${path}`, {
      cache: "no-store",
      ...init,
      headers: {
        accept: "application/json",
        ...(cookie ? { cookie } : {}),
        ...(init.headers ?? {}),
      },
    });
    const body = await response.json().catch(() => null);

    if (!response.ok || !body || body.data === null) {
      return {
        ok: false,
        status: response.status,
        code: body?.error?.code ?? "INTERNAL_ERROR",
        message:
          body?.error?.message ?? "The API returned an error response.",
      };
    }

    return {
      ok: true,
      data: body.data as T,
      meta: (body.meta ?? null) as Record<string, unknown> | null,
    };
  } catch {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "The API could not be reached.",
    };
  }
}
