import { requireSession } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess } from "~/lib/http";
import {
  getReservationById,
  ReservationServiceError,
} from "~/lib/reservations/service";
import { handleRouteError } from "~/lib/route-error";
import { reservationIdParamsSchema } from "~/lib/validation/reservation";

/**
 * /api/reservations/[id]
 *
 * GET read a single reservation if the signed-in user owns it (engineer),
 *     owns its inventory (holder), or is an administrator/coordinator.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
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

    const db = getDb();
    const reservation = await getReservationById(db, {
      reservationId: parsedId.data.id,
      actor: auth.user,
    });

    return apiSuccess(reservation);
  } catch (error) {
    if (error instanceof ReservationServiceError) {
      return apiFailure(error.status, error.code, error.message, error.details);
    }
    return handleRouteError(error);
  }
}
