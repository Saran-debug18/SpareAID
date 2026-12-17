import { requireSession } from "~/lib/auth";
import { DEFAULT_TX_OPTIONS, getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { enforceRateLimit, rateLimitMaxFromEnv } from "~/lib/rate-limit";
import { ScopedAccessError } from "~/lib/inventory/queries";
import { normalizeDesignation } from "~/lib/normalize";
import { createReference } from "~/lib/reference";
import { listScopedRequests, spareRequestSelect as requestSelect } from "~/lib/requests/queries";
import { handleRouteError } from "~/lib/route-error";
import {
  requestQuerySchema,
  spareRequestCreateSchema,
} from "~/lib/validation/request";

/**
 * /api/requests
 *
 * GET  list spare requests visible to the session
 * POST create one spare request for the signed-in engineer
 *
 * Authorization:
 *   - ENGINEER: reads only its own requests; creates requests for itself.
 *     The requester is always the session user. Any requesterEmail or
 *     requesterName in the body is rejected by the strict schema.
 *   - ADMIN: reads all requests and may create one for itself.
 *   - HOLDER: 403.
 *   - No valid session: 401.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function validationFailure(error: { issues: { path: (string | number)[]; message: string }[] }) {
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
    const user = auth.user;

    if (user.role !== "ENGINEER" && user.role !== "ADMIN") {
      return apiFailure(
        403,
        "FORBIDDEN",
        "Only engineer and administrator accounts can read spare requests.",
      );
    }

    const url = new URL(request.url);
    const parsed = requestQuerySchema.safeParse(
      Object.fromEntries(url.searchParams),
    );

    if (!parsed.success) return validationFailure(parsed.error);

    const db = getDb();
    const result = await listScopedRequests(db, user, parsed.data);
    return apiSuccess(result.items, { meta: result.meta });
  } catch (error) {
    if (error instanceof ScopedAccessError) {
      return apiFailure(
        error.status,
        error.code as "FORBIDDEN",
        error.message,
      );
    }
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const user = auth.user;

    if (user.role !== "ENGINEER" && user.role !== "ADMIN") {
      return apiFailure(
        403,
        "FORBIDDEN",
        "Only engineer and administrator accounts can create spare requests.",
      );
    }

    const json = await readJsonBody(request);
    if (!json.ok) return json.response;

    const parsed = spareRequestCreateSchema.safeParse(json.body);
    if (!parsed.success) return validationFailure(parsed.error);

    const input = parsed.data;
    const db = getDb();
    const rateCheck = await enforceRateLimit(db, {
      scope: "request:create:user",
      identifier: user.id,
      limit: rateLimitMaxFromEnv("RATE_LIMIT_REQUEST_MAX", 40),
      windowMs: 5 * 60_000,
      message: "Too many spare requests submitted in a short window. Wait before creating more.",
    });
    if (!rateCheck.ok) return rateCheck.response;

    // Identity comes from the validated session only.
    const requester = { id: user.id, email: user.email, name: user.name };

    const created = await db.$transaction(async (tx) => {
      const spareRequest = await tx.spareRequest.create({
        data: {
          reference: createReference("SR"),
          requesterId: requester.id,
          designation: input.designation,
          normalizedDesignation: normalizeDesignation(input.designation),
          manufacturer: input.manufacturer,
          boreMm: input.boreMm ?? null,
          outerDiameterMm: input.outerDiameterMm ?? null,
          widthMm: input.widthMm ?? null,
          quantity: input.quantity,
          urgency: input.urgency,
          status: "SOURCING",
          machineLine: input.machineLine,
          notes: input.notes,
          neededBy: input.neededBy,
        },
        select: requestSelect,
      });

      await tx.auditLog.create({
        data: {
          action: "request.created",
          entityType: "SpareRequest",
          entityId: spareRequest.id,
          actorId: requester.id,
          summary: `Request ${spareRequest.reference} created for ${spareRequest.designation}.`,
          metadata: {
            designation: spareRequest.designation,
            quantity: spareRequest.quantity,
            urgency: spareRequest.urgency,
            status: spareRequest.status,
          },
        },
      });

      return spareRequest;
    }, DEFAULT_TX_OPTIONS);

    return apiSuccess(created, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
