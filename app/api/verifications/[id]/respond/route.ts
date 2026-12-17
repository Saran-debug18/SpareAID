import { requireSession } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import {
  verificationIdParamsSchema,
  verificationResponseCreateSchema,
} from "~/lib/validation/verification";
import {
  submitInAppVerificationResponse,
  VerificationServiceError,
} from "~/lib/verification/service";

/**
 * POST /api/verifications/[id]/respond
 *
 * Allows an authenticated HOLDER linked to the verification request's holder
 * to submit a structured physical stock verification response directly inside
 * SpareAid without requiring Telegram.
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

export async function POST(request: Request, context: RouteContext) {
  try {
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const user = auth.user;

    if (user.role !== "HOLDER") {
      return apiFailure(
        403,
        "FORBIDDEN",
        "Only holder accounts can submit physical stock verification responses.",
      );
    }
    if (!user.holderId || !user.holder) {
      return apiFailure(
        403,
        "FORBIDDEN",
        "This holder account has no holder linked. Ask an administrator to link it.",
      );
    }

    const { id } = await context.params;
    const params = verificationIdParamsSchema.safeParse({ id });
    if (!params.success) return validationFailure(params.error);

    const json = await readJsonBody(request, { maxBytes: 8 * 1024 });
    if (!json.ok) return json.response;

    const body = verificationResponseCreateSchema.safeParse(json.body);
    if (!body.success) return validationFailure(body.error);

    const db = getDb();
    const verification = await submitInAppVerificationResponse(db, {
      verificationRequestId: params.data.id,
      responderUser: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        holderId: user.holderId,
      },
      outcome: body.data.outcome,
      confirmedDesignation: body.data.confirmedDesignation,
      confirmedQuantity: body.data.confirmedQuantity,
      confirmedCondition: body.data.confirmedCondition,
      note: body.data.note,
    });

    return apiSuccess(verification);
  } catch (error) {
    if (error instanceof VerificationServiceError) {
      return apiFailure(error.status, error.code, error.message, error.details);
    }
    return handleRouteError(error);
  }
}
