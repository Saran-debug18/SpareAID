import { requireSession } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import {
  completeReservation,
  ReservationServiceError,
} from "~/lib/reservations/service";
import { handleRouteError } from "~/lib/route-error";
import {
  reservationActionSchema,
  reservationIdParamsSchema,
} from "~/lib/validation/reservation";

/**
 * /api/reservations/[id]/complete
 *
 * POST mark an ACTIVE reservation COMPLETED (owning HOLDER, ADMIN, or COORDINATOR).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    const auth = await requireSession();
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    const parsedId = reservationIdParamsSchema.safeParse({ id });
    if (!parsedId.success) {
      return apiFailure(
        422,
        "VALIDATION_ERROR",
        "The request contains invalid fields.",
        parsedId.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      );
    }

    const json = await readJsonBody(request, { maxBytes: 4 * 1024 });
    if (!json.ok) return json.response;

    const body = reservationActionSchema.safeParse(json.body ?? {});
    if (!body.success) {
      return apiFailure(
        422,
        "VALIDATION_ERROR",
        "The request contains invalid fields.",
        body.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      );
    }

    const db = getDb();
    const reservation = await completeReservation(db, {
      reservationId: parsedId.data.id,
      actor: auth.user,
      notes: body.data.notes,
    });

    return apiSuccess(reservation);
  } catch (error) {
    if (error instanceof ReservationServiceError) {
      return apiFailure(error.status, error.code, error.message, error.details);
    }
    return handleRouteError(error);
  }
}
