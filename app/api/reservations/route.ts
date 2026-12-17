import { requireSession } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { enforceRateLimit, rateLimitMaxFromEnv } from "~/lib/rate-limit";
import {
  createReservation,
  DEFAULT_RESERVATION_HOLD_MINUTES,
  listReservations,
  ReservationServiceError,
} from "~/lib/reservations/service";
import { handleRouteError } from "~/lib/route-error";
import {
  reservationCreateSchema,
  reservationQuerySchema,
} from "~/lib/validation/reservation";

/**
 * /api/reservations
 *
 * GET  list reservations visible to the authenticated user (auto-expiring overdue holds)
 * POST create a 30-minute reservation atomically for an eligible MA-1.2 match
 *
 * Authorization:
 *   - ENGINEER: lists only own reservations; creates only for own spare requests.
 *   - HOLDER: lists only reservations on own holder's inventory; cannot create (403).
 *   - ADMIN / COORDINATOR: lists all reservations; ADMIN may create.
 *   - Unauthenticated: 401.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function validationFailure(error: {
  issues: { path: (string | number)[]; message: string }[];
}) {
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

export async function GET(request: Request) {
  try {
    const auth = await requireSession();
    if (!auth.ok) return auth.response;

    const url = new URL(request.url);
    const parsed = reservationQuerySchema.safeParse(
      Object.fromEntries(url.searchParams),
    );
    if (!parsed.success) return validationFailure(parsed.error);

    const db = getDb();
    const result = await listReservations(db, {
      actor: auth.user,
      ...parsed.data,
    });

    return apiSuccess(result.items, { meta: result.meta });
  } catch (error) {
    if (error instanceof ReservationServiceError) {
      return apiFailure(error.status, error.code, error.message, error.details);
    }
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireSession();
    if (!auth.ok) return auth.response;

    if (auth.user.role !== "ENGINEER" && auth.user.role !== "ADMIN") {
      return apiFailure(
        403,
        "FORBIDDEN",
        "Only engineer and administrator accounts can reserve stock.",
      );
    }

    const json = await readJsonBody(request, { maxBytes: 8 * 1024 });
    if (!json.ok) return json.response;

    const parsed = reservationCreateSchema.safeParse(json.body);
    if (!parsed.success) return validationFailure(parsed.error);

    const headerKey = request.headers.get("idempotency-key")?.trim();
    if (headerKey !== undefined && headerKey.length === 0) {
      return apiFailure(422, "VALIDATION_ERROR", "The request contains invalid fields.", [
        { path: "idempotencyKey", message: "Idempotency-Key header cannot be empty." },
      ]);
    }
    if (headerKey && headerKey.length > 128) {
      return apiFailure(422, "VALIDATION_ERROR", "The request contains invalid fields.", [
        {
          path: "idempotencyKey",
          message: "Idempotency-Key header can have at most 128 characters.",
        },
      ]);
    }
    if (
      headerKey &&
      parsed.data.idempotencyKey &&
      headerKey !== parsed.data.idempotencyKey
    ) {
      return apiFailure(422, "VALIDATION_ERROR", "The request contains invalid fields.", [
        {
          path: "idempotencyKey",
          message: "Idempotency-Key header and body idempotencyKey do not match.",
        },
      ]);
    }

    const db = getDb();
    const rateCheck = await enforceRateLimit(db, {
      scope: "reservation:create:user",
      identifier: auth.user.id,
      limit: rateLimitMaxFromEnv("RATE_LIMIT_RESERVATION_MAX", 60),
      windowMs: 5 * 60_000,
      message: "Too many reservation requests in a short window. Wait before retrying.",
    });
    if (!rateCheck.ok) return rateCheck.response;

    const result = await createReservation(db, {
      actor: auth.user,
      input: parsed.data,
      idempotencyKey: headerKey ?? parsed.data.idempotencyKey,
    });

    return apiSuccess(result.reservation, {
      status: result.deduplicated ? 200 : 201,
      meta: {
        holdMinutes: DEFAULT_RESERVATION_HOLD_MINUTES,
        deduplicated: result.deduplicated,
      },
    });
  } catch (error) {
    if (error instanceof ReservationServiceError) {
      return apiFailure(error.status, error.code, error.message, error.details);
    }
    return handleRouteError(error);
  }
}
