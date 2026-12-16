import type { Prisma, PrismaClient, RequestStatus, RequestUrgency } from "@prisma/client";
import type { SessionUser } from "../auth-profile.ts";
import { ScopedAccessError } from "../inventory/queries.ts";

/**
 * Shared role-scoped spare request read queries for API routes and SSR pages.
 */

export const spareRequestSelect = {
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

export type ScopedRequestParams = {
  page?: number;
  pageSize?: number;
  status?: RequestStatus;
  urgency?: RequestUrgency;
  designation?: string;
  requesterEmail?: string;
};

export async function listScopedRequests(
  db: PrismaClient,
  user: SessionUser,
  params: ScopedRequestParams = {},
) {
  if (user.role !== "ENGINEER" && user.role !== "ADMIN") {
    throw new ScopedAccessError(
      403,
      "FORBIDDEN",
      "Only engineer and administrator accounts can read spare requests.",
    );
  }

  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 25;
  const filters: Prisma.SpareRequestWhereInput[] = [];

  if (user.role === "ENGINEER") {
    if (params.requesterEmail && params.requesterEmail !== user.email.toLowerCase()) {
      throw new ScopedAccessError(
        403,
        "FORBIDDEN",
        "An engineer can only read its own requests.",
      );
    }
    filters.push({ requesterId: user.id });
  } else if (params.requesterEmail) {
    filters.push({ requester: { email: params.requesterEmail } });
  }

  if (params.status) filters.push({ status: params.status });
  if (params.urgency) filters.push({ urgency: params.urgency });
  if (params.designation) {
    filters.push({
      designation: { contains: params.designation, mode: "insensitive" },
    });
  }

  const where: Prisma.SpareRequestWhereInput =
    filters.length > 0 ? { AND: filters } : {};

  const [total, rawRequests] = await Promise.all([
    db.spareRequest.count({ where }),
    db.spareRequest.findMany({
      where,
      select: spareRequestSelect,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const items = rawRequests.map((r) => ({
    ...r,
    neededBy: r.neededBy ? r.neededBy.toISOString() : null,
    closedAt: r.closedAt ? r.closedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));

  return {
    items,
    meta: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}
