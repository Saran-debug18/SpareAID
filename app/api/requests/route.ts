import { Prisma } from "@prisma/client";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { normalizeDesignation } from "~/lib/normalize";
import { createReference } from "~/lib/reference";
import { handleRouteError } from "~/lib/route-error";
import {
  requestQuerySchema,
  spareRequestCreateSchema,
} from "~/lib/validation/request";

/**
 * /api/requests
 *
 * GET  list spare requests
 * POST create one spare request
 *
 * SECURITY: these routes are not production-ready. There is no authentication
 * or authorization. POST accepts `requesterEmail` and resolves the requester by
 * email, so a caller can claim any identity. Replace this with the
 * authenticated session and a server-side role check before production.
 *
 * The matching engine is not called here. Requests are stored only.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSelect = {
  id: true,
  reference: true,
  designation: true,
  normalizedDesignation: true,
  manufacturer: true,
  boreMm: true,
  outerDiameterMm: true,
  widthMm: true,
  quantity: true,
  urgency: true,
  status: true,
  machineLine: true,
  notes: true,
  neededBy: true,
  closedAt: true,
  createdAt: true,
  updatedAt: true,
  requester: {
    select: { id: true, email: true, name: true, role: true },
  },
  _count: { select: { verifications: true, reservations: true } },
} satisfies Prisma.SpareRequestSelect;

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
    const url = new URL(request.url);
    const parsed = requestQuerySchema.safeParse(
      Object.fromEntries(url.searchParams),
    );

    if (!parsed.success) return validationFailure(parsed.error);

    const { page, pageSize, status, urgency, designation, requesterEmail } =
      parsed.data;

    const filters: Prisma.SpareRequestWhereInput[] = [];

    if (status) filters.push({ status });
    if (urgency) filters.push({ urgency });
    if (designation) {
      filters.push({
        designation: { contains: designation, mode: "insensitive" },
      });
    }
    if (requesterEmail) filters.push({ requester: { email: requesterEmail } });

    const where: Prisma.SpareRequestWhereInput =
      filters.length > 0 ? { AND: filters } : {};

    const db = getDb();
    const [total, requests] = await db.$transaction([
      db.spareRequest.count({ where }),
      db.spareRequest.findMany({
        where,
        select: requestSelect,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return apiSuccess(requests, {
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const json = await readJsonBody(request);
    if (!json.ok) return json.response;

    const parsed = spareRequestCreateSchema.safeParse(json.body);
    if (!parsed.success) return validationFailure(parsed.error);

    const input = parsed.data;
    const db = getDb();

    // Placeholder identity: replace with the authenticated session.
    const requester = await db.user.upsert({
      where: { email: input.requesterEmail },
      update: {},
      create: {
        email: input.requesterEmail,
        name: input.requesterName ?? input.requesterEmail.split("@")[0],
        role: "ENGINEER",
      },
      select: { id: true, email: true, name: true },
    });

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
    });

    return apiSuccess(created, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
