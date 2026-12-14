/**
 * JSON call from a client component to this app's API.
 *
 * The result separates "the API rejected the input" from "the API failed", and
 * turns Zod details into a field map so a form can mark the exact inputs.
 */

export type ClientApiResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      message: string;
      fields: Record<string, string>;
      status: number;
    };

export async function sendJson<T>(
  path: string,
  method: "POST" | "PATCH",
  body: unknown,
  headers: Record<string, string> = {},
): Promise<ClientApiResult<T>> {
  try {
    const response = await fetch(path, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

    const parsed = await response.json().catch(() => null);

    if (!response.ok || !parsed || parsed.data === null) {
      const details = Array.isArray(parsed?.error?.details)
        ? (parsed.error.details as { path?: string; message?: string }[])
        : [];
      const fields: Record<string, string> = {};
      for (const detail of details) {
        if (detail?.path && detail?.message) fields[detail.path] = detail.message;
      }

      return {
        ok: false,
        status: response.status,
        message:
          parsed?.error?.message ??
          "The server did not accept the request. Nothing was saved.",
        fields,
      };
    }

    return { ok: true, data: parsed.data as T };
  } catch {
    return {
      ok: false,
      status: 503,
      message:
        "The API could not be reached. Nothing was saved and no stock changed.",
      fields: {},
    };
  }
}
