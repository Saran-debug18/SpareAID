import { z } from "zod";
import { requireSession } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { enforceRateLimit, rateLimitMaxFromEnv } from "~/lib/rate-limit";
import { handleRouteError } from "~/lib/route-error";
import { requestIdParamsSchema } from "~/lib/validation/match";
import { listRequestVerifications } from "~/lib/verification/queries";
import {
  createVerificationRequest,
  VerificationServiceError,
} from "~/lib/verification/service";

/**
 * /api/requests/[id]/verifications
 *
 * GET  physical check requests for one spare request
 * POST ask the linked holder of one eligible MA-1.2 match to inspect the stock
 *
 * Authorization:
 *   - The owning ENGINEER can read and create checks for its own request.
 *   - ADMIN can read and create checks for any request.
 *   - Another engineer's request gives 403. HOLDER gives 403. No session: 401.
 *
 * The body names only an inventory item id. Holder identity, chat id and
 * request ownership come from the database and session. Only a candidate in
 * the ranked MA-1.2 matches (`tiers.matches`) can receive a check; T4,
 * rejected and unacknowledged T3 candidates are refused.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

const createVerificationSchema = z
  .object({
    inventoryItemId: z
      .string()
      .trim()
      .min(1, "An inventory item id is required.")
      .max(64, "An inventory item id can have at most 64 characters.")
      .regex(
        /^[A-Za-z0-9_-]+$/,
        "Use an inventory item id with letters, digits, dashes or underscores only.",
      ),
  })
  .strict();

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

async function authorizeRequest(requestId: string) {
  const auth = await requireSession();
  if (!auth.ok) return { ok: false as const, response: auth.response };
  const user = auth.user;

  if (user.role !== "ENGINEER" && user.role !== "ADMIN") {
    return {
      ok: false as const,
      response: apiFailure(
        403,
        "FORBIDDEN",
        "Only engineer and administrator accounts can request physical checks.",
      ),
    };
  }

  const db = getDb();
  const request = await db.spareRequest.findUnique({
    where: { id: requestId },
    select: { id: true, requesterId: true },
  });
  if (!request) {
    return {
      ok: false as const,
      response: apiFailure(404, "NOT_FOUND", "No spare request exists with this id."),
    };
  }
  if (user.role === "ENGINEER" && request.requesterId !== user.id) {
    return {
      ok: false as const,
      response: apiFailure(
        403,
        "FORBIDDEN",
        "An engineer can only request checks for its own requests.",
      ),
    };
  }
  return { ok: true as const, user, request };
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const params = requestIdParamsSchema.safeParse({ id });
    if (!params.success) return validationFailure(params.error);

    const access = await authorizeRequest(params.data.id);
    if (!access.ok) return access.response;

    const db = getDb();
    const data = await listRequestVerifications(db, params.data.id);
    return apiSuccess(data);
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const params = requestIdParamsSchema.safeParse({ id });
    if (!params.success) return validationFailure(params.error);

    const access = await authorizeRequest(params.data.id);
    if (!access.ok) return access.response;

    const json = await readJsonBody(request, { maxBytes: 4 * 1024 });
    if (!json.ok) return json.response;

    const body = createVerificationSchema.safeParse(json.body);
    if (!body.success) return validationFailure(body.error);

    const db = getDb();
    const rateCheck = await enforceRateLimit(db, {
      scope: "verification:create:user",
      identifier: access.user.id,
      limit: rateLimitMaxFromEnv("RATE_LIMIT_VERIFICATION_MAX", 40),
      windowMs: 5 * 60_000,
      message: "Too many verification requests created in a short window. Wait before creating more.",
    });
    if (!rateCheck.ok) return rateCheck.response;

    const result = await createVerificationRequest(db, {
      requestId: params.data.id,
      inventoryItemId: body.data.inventoryItemId,
      actor: {
        id: access.user.id,
        name: access.user.name,
        role: access.user.role,
      },
    });

    return apiSuccess(result, {
      status: result.reused ? 200 : 201,
      meta: {
        ruleSetVersion: "MA-1.2",
        duplicateNotificationPrevented: result.reused && !result.sent,
      },
    });
  } catch (error) {
    if (error instanceof VerificationServiceError) {
      return apiFailure(error.status, error.code, error.message, error.details);
    }
    return handleRouteError(error);
  }
}
