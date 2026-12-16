import { requireAdmin } from "~/lib/admin-auth";
import { requireSession } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import { holderRegistrationSchema } from "~/lib/validation/holder";

/**
 * /api/holders
 *
 * GET  list holders with public fields only
 * POST register one holder (administrative)
 *
 * GET:
 *   - ADMIN:  all holders
 *   - HOLDER: only its own holder
 *   - ENGINEER / no session: 403 / 401
 *   Private fields (contact name, contact email, phone, coordinates, notes)
 *   are never selected.
 *
 * POST accepts the ADMIN_TOKEN header or an authenticated ADMIN session.
 * Holder accounts cannot register holders.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const holderSelect = {
  id: true,
  code: true,
  name: true,
  area: true,
  city: true,
  country: true,
  active: true,
  createdAt: true,
  _count: { select: { inventory: true } },
} as const;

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

export async function GET() {
  try {
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const user = auth.user;

    const db = getDb();

    if (user.role === "ADMIN") {
      const holders = await db.holder.findMany({
        select: holderSelect,
        orderBy: [{ active: "desc" }, { code: "asc" }],
        take: 300,
      });
      return apiSuccess(holders, { meta: { total: holders.length } });
    }

    if (user.role === "HOLDER") {
      if (!user.holderId) {
        return apiFailure(
          403,
          "FORBIDDEN",
          "This holder account has no holder linked. Ask an administrator to link it.",
        );
      }
      const holders = await db.holder.findMany({
        where: { id: user.holderId },
        select: holderSelect,
        take: 1,
      });
      return apiSuccess(holders, { meta: { total: holders.length } });
    }

    return apiFailure(
      403,
      "FORBIDDEN",
      "Only holder and administrator accounts can list holders.",
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin(request);
    if (!admin.ok) return admin.response;

    const json = await readJsonBody(request);
    if (!json.ok) return json.response;

    const parsed = holderRegistrationSchema.safeParse(json.body);
    if (!parsed.success) return validationFailure(parsed.error);

    const input = parsed.data;
    const db = getDb();

    const created = await db.$transaction(async (tx) => {
      const holder = await tx.holder.create({
        data: {
          code: input.code,
          name: input.name,
          contactName: input.contactName,
          contactEmail: input.contactEmail,
          phone: input.phone,
          area: input.area,
          city: input.city,
          country: input.country,
          latitude: input.latitude,
          longitude: input.longitude,
          notes: input.notes,
        },
        select: holderSelect,
      });

      await tx.auditLog.create({
        data: {
          action: "holder.registered",
          entityType: "Holder",
          entityId: holder.id,
          actorId: admin.actorId,
          summary: `Holder ${holder.code} registered as ${holder.name}.`,
          metadata: { code: holder.code, active: holder.active, via: admin.via },
        },
      });

      return holder;
    });

    return apiSuccess(created, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
