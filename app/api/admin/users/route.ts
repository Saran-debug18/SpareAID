import { requireAdmin } from "~/lib/admin-auth";
import { DEFAULT_TX_OPTIONS, getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import { adminUserAssignSchema } from "~/lib/validation/auth";

/**
 * POST /api/admin/users
 *
 * Assign the SpareAid role (and holder, for HOLDER) to an account that has
 * already signed up. Requires the admin token or an authenticated ADMIN.
 *
 * A holder account is never linked by the user-supplied holder code on
 * registration. An administrator makes the link here, and every change is
 * audited.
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

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin(request);
    if (!admin.ok) return admin.response;

    const json = await readJsonBody(request);
    if (!json.ok) return json.response;

    const parsed = adminUserAssignSchema.safeParse(json.body);
    if (!parsed.success) return validationFailure(parsed.error);

    const { email, role, holderCode } = parsed.data;
    const db = getDb();

    const user = await db.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true, email: true, name: true, role: true, holderId: true },
    });
    if (!user) {
      return apiFailure(
        404,
        "NOT_FOUND",
        "No SpareAid account exists with this email. The person must sign up first.",
      );
    }

    let holderId: string | null = null;
    if (role === "HOLDER") {
      const holder = await db.holder.findUnique({
        where: { code: holderCode! },
        select: { id: true, code: true },
      });
      if (!holder) {
        return apiFailure(
          404,
          "NOT_FOUND",
          "Holder not found. Register the holder before linking an account.",
        );
      }
      holderId = holder.id;
    }

    const updated = await db.$transaction(async (tx) => {
      const row = await tx.user.update({
        where: { id: user.id },
        data: { role, holderId },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          holderId: true,
          holder: { select: { id: true, code: true, name: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          action: "user.role.assigned",
          entityType: "User",
          entityId: row.id,
          actorId: admin.actorId,
          summary: `Account ${row.email} set to ${row.role}${row.holder ? ` for holder ${row.holder.code}` : ""}.`,
          metadata: {
            email: row.email,
            previousRole: user.role,
            role: row.role,
            holderCode: row.holder?.code ?? null,
            via: admin.via,
          },
        },
      });

      return row;
    }, DEFAULT_TX_OPTIONS);

    return apiSuccess(updated);
  } catch (error) {
    return handleRouteError(error);
  }
}
