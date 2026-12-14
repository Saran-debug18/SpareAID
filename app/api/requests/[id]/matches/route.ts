import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import { createMatchService, MatchRequestNotFoundError, MatchServiceInputError } from "~/lib/matching-service/service";
import { createPrismaMatchRepository } from "~/lib/matching-service/prisma-repository";
import {
  matchAcknowledgementSchema,
  matchQuerySchema,
  requestIdParamsSchema,
} from "~/lib/validation/match";

/**
 * /api/requests/[id]/matches
 *
 * GET  classify eligible stock against one persisted request
 * POST the same, with an explicit engineer acknowledgement of T3 differences
 *
 * Read-only matching. No stock is reserved, no holder is contacted and no
 * cross-reference record is created. T4 is returned separately and never
 * ranked. Holder contact details, coordinates and bin locations are not part
 * of the response.
 *
 * SECURITY: there is no authentication in this milestone, so the POST records
 * the request's requester email as the acknowledging engineer.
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

export async function GET(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const params = requestIdParamsSchema.safeParse({ id });
    if (!params.success) return validationFailure(params.error);

    const url = new URL(request.url);
    const query = matchQuerySchema.safeParse(Object.fromEntries(url.searchParams));
    if (!query.success) return validationFailure(query.error);

    const db = getDb();
    const service = createMatchService(createPrismaMatchRepository(db), {
      staleAfterDays: query.data.staleAfterDays,
    });

    const data = await service.getMatches(params.data.id);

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

    const json = await readJsonBody(request);
    if (!json.ok) return json.response;

    const body = matchAcknowledgementSchema.safeParse(json.body);
    if (!body.success) return validationFailure(body.error);

    const db = getDb();
    const service = createMatchService(createPrismaMatchRepository(db));

    const data = await service.acknowledgeMatches(params.data.id, {
      note: body.data.note,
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
