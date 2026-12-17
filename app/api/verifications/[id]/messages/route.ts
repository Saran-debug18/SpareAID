import { requireSession } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import {
  verificationIdParamsSchema,
  verificationMessageCreateSchema,
} from "~/lib/validation/verification";
import {
  postVerificationMessage,
  VerificationServiceError,
} from "~/lib/verification/service";

/**
 * POST /api/verifications/[id]/messages
 *
 * Appends a message to the verification-request timeline. Authorized only for
 * the owning engineer, the linked holder, or an administrator/coordinator.
 * Plain messages never alter stock quantities or verification outcomes.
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

    if (user.role === "HOLDER" && !user.holderId) {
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

    const body = verificationMessageCreateSchema.safeParse(json.body);
    if (!body.success) return validationFailure(body.error);

    const db = getDb();
    const message = await postVerificationMessage(db, {
      verificationRequestId: params.data.id,
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        holderId: user.holderId,
      },
      content: body.data.content,
    });

    return apiSuccess(message, { status: 201 });
  } catch (error) {
    if (error instanceof VerificationServiceError) {
      return apiFailure(error.status, error.code, error.message, error.details);
    }
    return handleRouteError(error);
  }
}
