import { requireSession, type SessionUser } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import { getAuthorizedMatches } from "~/lib/matching-service/authorized";
import { createMatchService, MatchRequestNotFoundError, MatchServiceInputError } from "~/lib/matching-service/service";
import { createPrismaMatchRepository } from "~/lib/matching-service/prisma-repository";
import { expireOverdueReservations } from "~/lib/reservations/service";
import {
  matchAcknowledgementSchema,
  matchQuerySchema,
  requestIdParamsSchema,
} from "~/lib/validation/match";

/**
 * /api/requests/[id]/matches
 *
 * GET  classify eligible stock against one persisted request
 * POST the same, with the signed-in engineer's acknowledgement of T3 differences
 *
 * Authorization:
 *   - The owning ENGINEER can read and acknowledge its own request.
 *   - ADMIN can read and acknowledge any request.
 *   - Another engineer's request gives 403. HOLDER gives 403. No session: 401.
 *
 * The acknowledgement identity is the authenticated session user, never an
 * email supplied by the request or the body. Holder contact details,
 * coordinates and bin locations are not part of the response.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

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

function serviceFailure(error: unknown) {
  if (error instanceof MatchRequestNotFoundError) {
    return apiFailure(
      404,
      "NOT_FOUND",
      "No spare request exists with this id.",
    );
  }
  if (error instanceof MatchServiceInputError) {
    return apiFailure(422, "VALIDATION_ERROR", error.message, {
      path: "designation",
      issues: error.issues,
    });
  }
  return handleRouteError(error);
}

type RequestAccess =
  | { ok: true }
  | { ok: false; response: ReturnType<typeof apiFailure> };

async function authorizeRequest(user: SessionUser, requestId: string): Promise<RequestAccess> {
  if (user.role !== "ENGINEER" && user.role !== "ADMIN") {
    return {
      ok: false,
      response: apiFailure(
        403,
        "FORBIDDEN",
        "Only engineer and administrator accounts can access request matching.",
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
      ok: false,
      response: apiFailure(404, "NOT_FOUND", "No spare request exists with this id."),
    };
  }

  if (user.role === "ENGINEER" && request.requesterId !== user.id) {
    return {
      ok: false,
      response: apiFailure(
        403,
        "FORBIDDEN",
        "An engineer can only access its own requests.",
      ),
    };
  }

  return { ok: true };
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const params = requestIdParamsSchema.safeParse({ id });
    if (!params.success) return validationFailure(params.error);

    const url = new URL(request.url);
    const query = matchQuerySchema.safeParse(Object.fromEntries(url.searchParams));
    if (!query.success) return validationFailure(query.error);

    const auth = await requireSession();
    if (!auth.ok) return auth.response;

    const db = getDb();
    const outcome = await getAuthorizedMatches(db, auth.user, params.data.id, {
      staleAfterDays: query.data.staleAfterDays,
    });
    if (!outcome.ok) {
      return apiFailure(outcome.status, outcome.code, outcome.message);
    }
    const data = outcome.data;

    return apiSuccess(data, {
      meta: {
        ruleSetVersion: data.ruleSetVersion,
        staleAfterDays: data.policy.staleAfterDays,
        t3RequiresAcknowledgement: true,
      },
    });
  } catch (error) {
    return serviceFailure(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const params = requestIdParamsSchema.safeParse({ id });
    if (!params.success) return validationFailure(params.error);

    // Authenticate and authorize before reading the body, so an unauthenticated
    // caller always receives 401 and a foreign caller always receives 403.
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const user = auth.user;

    const access = await authorizeRequest(user, params.data.id);
    if (!access.ok) return access.response;

    const json = await readJsonBody(request);
    if (!json.ok) return json.response;

    const body = matchAcknowledgementSchema.safeParse(json.body);
    if (!body.success) return validationFailure(body.error);

    const db = getDb();
    await expireOverdueReservations(db);
    const service = createMatchService(createPrismaMatchRepository(db));

    const data = await service.acknowledgeMatches(params.data.id, {
      note: body.data.note,
      acknowledgedBy: user.email,
      acknowledgedByUserId: user.id,
    });

    return apiSuccess(data, {
      meta: {
        ruleSetVersion: data.ruleSetVersion,
        acknowledgedT3: data.tiers.matches.filter(
          (candidate) => candidate.tier === "T3",
        ).length,
      },
    });
  } catch (error) {
    return serviceFailure(error);
  }
}
