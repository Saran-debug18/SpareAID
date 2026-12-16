import { Prisma } from "@prisma/client";
import { EnvValidationError } from "./env.ts";
import { SupabaseConfigError } from "./supabase/config.ts";
import type { ApiErrorCode } from "./http.ts";

/**
 * Map an error to the shared JSON failure fields.
 *
 * This module builds no HTTP response, so a test can call it without a Next.js
 * runtime. `route-error.ts` turns the result into a response.
 *
 * Error messages that may contain connection details are never returned.
 */
export type ErrorFailure = {
  status: number;
  code: ApiErrorCode;
  message: string;
  details: unknown;
};

export function failureForError(error: unknown): ErrorFailure {
  if (error instanceof SupabaseConfigError) {
    console.error("[api] Supabase Auth is not configured");
    return {
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message:
        "Authentication is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY and restart the server.",
      details: null,
    };
  }

  if (error instanceof EnvValidationError) {
    console.error("[api] environment is not configured");
    return {
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "The API is not configured. Set DATABASE_URL and restart the server.",
      details: null,
    };
  }

  if (error instanceof Prisma.PrismaClientInitializationError) {
    // Log only the Prisma code. The message can contain host and user details.
    console.error(
      "[api] database initialization failed:",
      error.errorCode ?? "no code",
    );
    if (error.errorCode === "P1000") {
      return {
        status: 503,
        code: "SERVICE_UNAVAILABLE",
        message:
          "The database rejected the connection. Check the database credentials in the server environment.",
        details: null,
      };
    }
    return {
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "The database is not reachable.",
      details: null,
    };
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case "P2002":
        return {
          status: 409,
          code: "CONFLICT",
          message: "A record with the same unique values already exists.",
          details: null,
        };
      case "P2003":
        return {
          status: 409,
          code: "CONFLICT",
          message: "A related record does not exist or is still in use.",
          details: null,
        };
      case "P2025":
        return {
          status: 404,
          code: "NOT_FOUND",
          message: "The record was not found.",
          details: null,
        };
      case "P2034":
        return {
          status: 409,
          code: "CONFLICT",
          message: "The operation conflicted with a concurrent update. Retry the request.",
          details: null,
        };
      case "P2024":
      case "P2028":
        return {
          status: 503,
          code: "SERVICE_UNAVAILABLE",
          message: "The database is busy processing concurrent requests. Try again.",
          details: null,
        };
      case "P1001":
      case "P1002":
      case "P1008":
      case "P1017":
        return {
          status: 503,
          code: "SERVICE_UNAVAILABLE",
          message: "The database is not reachable.",
          details: null,
        };
    }
  }

  console.error(
    "[api] unhandled error:",
    error instanceof Error ? error.name : "UnknownError",
  );
  return {
    status: 500,
    code: "INTERNAL_ERROR",
    message: "An unexpected error occurred. Try again.",
    details: null,
  };
}
