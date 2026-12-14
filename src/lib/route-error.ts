import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { EnvValidationError } from "./env";
import { apiFailure } from "./http";

/**
 * Map an unexpected error to the shared JSON error shape.
 *
 * Error messages that may contain connection details are never sent to the
 * client. Only the error class name is written to the server log.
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

  if (error instanceof EnvValidationError) {
    console.error("[api] environment is not configured");
    return apiFailure(
      503,
      "SERVICE_UNAVAILABLE",
      "The API is not configured. Set DATABASE_URL and restart the server.",
    );
  }

  if (error instanceof Prisma.PrismaClientInitializationError) {
    // Log only the Prisma code. The message can contain host and user details.
    console.error(
      "[api] database initialization failed:",
      error.errorCode ?? "no code",
    );
    if (error.errorCode === "P1000") {
      return apiFailure(
        503,
        "SERVICE_UNAVAILABLE",
        "The database rejected the connection. Check the database credentials in the server environment.",
      );
    }
    return apiFailure(
      503,
      "SERVICE_UNAVAILABLE",
      "The database is not reachable.",
    );
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case "P2002":
        return apiFailure(
          409,
          "CONFLICT",
          "A record with the same unique values already exists.",
        );
      case "P2003":
        return apiFailure(
          409,
          "CONFLICT",
          "A related record does not exist or is still in use.",
        );
      case "P2025":
        return apiFailure(404, "NOT_FOUND", "The record was not found.");
      case "P1001":
      case "P1002":
      case "P1008":
      case "P1017":
        return apiFailure(
          503,
          "SERVICE_UNAVAILABLE",
          "The database is not reachable.",
        );
    }
  }

  console.error(
    "[api] unhandled error:",
    error instanceof Error ? error.name : "UnknownError",
  );
  return apiFailure(
    500,
    "INTERNAL_ERROR",
    "An unexpected error occurred. Try again.",
  );
}
