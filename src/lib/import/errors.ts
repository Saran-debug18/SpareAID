import type { ApiErrorCode } from "../http.ts";

/** Error with a safe HTTP status, code and message for import API routes. */
export class ImportApiError extends Error {
  status: number;
  code: ApiErrorCode;
  details: unknown;

  constructor(
    status: number,
    code: ApiErrorCode,
    message: string,
    details: unknown = null,
  ) {
    super(message);
    this.name = "ImportApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
