import { requireSession } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, verifySameOriginCookieWrite } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import { verificationIdParamsSchema } from "~/lib/validation/verification";
import {
  markVerificationRead,
  VerificationServiceError,
} from "~/lib/verification/service";

/**
 * POST /api/verifications/[id]/read
 *
 * Marks the verification conversation as read for the signed-in user.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    const csrfError = verifySameOriginCookieWrite(request);
    if (csrfError) return csrfError;

    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const user = auth.user;

    const { id } = await context.params;
    const params = verificationIdParamsSchema.safeParse({ id });
    if (!params.success) {
      return apiFailure(422, "VALIDATION_ERROR", "Invalid verification id.");
    }

    const db = getDb();
    const result = await markVerificationRead(db, {
      verificationRequestId: params.data.id,
      user: {
        id: user.id,
        role: user.role,
        holderId: user.holderId,
      },
    });

    return apiSuccess(result);
  } catch (error) {
    if (error instanceof VerificationServiceError) {
      return apiFailure(error.status, error.code, error.message, error.details);
    }
    return handleRouteError(error);
  }
}
