import { ZodError } from "zod";
import { failureForError } from "./api-errors.ts";
import { apiFailure } from "./http.ts";

/**
 * Map an unexpected error to the shared JSON error shape.
 *
 * The mapping itself lives in `api-errors.ts` so a test can call it without a
 * Next.js runtime. Messages that may contain connection details never reach the
 * client.
 */
export function handleRouteError(error: unknown) {
  if (error instanceof ZodError) {
    return apiFailure(
      422,
      "VALIDATION_ERROR",
      "The request contains invalid fields.",
      error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }

  const failure = failureForError(error);
  return apiFailure(failure.status, failure.code, failure.message, failure.details);
}
