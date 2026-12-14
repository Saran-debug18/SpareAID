import { requireAdminToken } from "~/lib/admin-auth";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import { holderRegistrationSchema } from "~/lib/validation/holder";

/**
 * /api/holders
 *
 * GET  list holders for the inventory holder picker
 * POST register one holder
 *
 * The list returns only public fields: no contact name, contact email, phone,
 * coordinates or notes.
 *
 * POST is an administrative write. Authentication does not exist in this
 * milestone, so the route is closed unless `ADMIN_TOKEN` is set and the caller
 * sends the same value in `x-admin-token`. This keeps an administrative
 * operation off the public internet until real authentication exists.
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
    const db = getDb();
    const holders = await db.holder.findMany({
      select: holderSelect,
      orderBy: [{ active: "desc" }, { code: "asc" }],
      take: 300,
    });

    return apiSuccess(holders, { meta: { total: holders.length } });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const denied = requireAdminToken(request);
    if (denied) return denied;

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
          summary: `Holder ${holder.code} registered as ${holder.name}.`,
          metadata: { code: holder.code, active: holder.active },
        },
      });

      return holder;
    });

    return apiSuccess(created, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
