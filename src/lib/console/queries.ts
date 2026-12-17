import type { Prisma, PrismaClient } from "@prisma/client";
import type { SessionUser } from "../auth.ts";
import { freshnessOf } from "../inventory-shared.ts";
import { DEFAULT_STALE_AFTER_DAYS } from "../matching-service/service.ts";
import {
  expireOverdueReservations,
  listReservations,
  type SerializedReservation,
} from "../reservations/service.ts";
import { expireOverdueVerifications } from "../verification/service.ts";

/**
 * Role-scoped PostgreSQL read queries for the dashboard overview and activity log.
 *
 * Every query enforces ownership by `SessionUser.role`, `user.id`, and
 * `user.holderId` so engineers never see other engineers' requests or holders'
 * private inventory, and holders never see other holders' stock or unrelated
 * engineer requests.
 */

export type MetricCardItem = {
  label: string;
  value: string;
  meta: string;
  trend: string;
  accent?: boolean;
};

export type DashboardRequestItem = {
  id: string;
  reference: string;
  designation: string;
  manufacturer: string | null;
  quantity: number;
  urgency: string;
  status: string;
  machineLine: string | null;
  updatedAt: string;
  reservationCount: number;
  activeReservationCount: number;
  verificationCount: number;
  latestVerificationStatus: string | null;
};

export type DashboardVerificationItem = {
  id: string;
  reference: string;
  requestId: string;
  requestReference: string;
  designation: string;
  holderCode: string;
  status: string;
  requestedQuantity: number;
  confirmedQuantity: number | null;
  responseSource: string | null;
  timestamp: string;
};

export type DashboardInventoryItem = {
  id: string;
  designation: string;
  manufacturer: string;
  binLocation: string | null;
  reportedQuantity: number;
  physicallyVerifiedQuantity: number | null;
  reservedQuantity: number;
  remainingReservableQuantity: number;
  updatedAt: string;
  stale: boolean;
};

export type DashboardInventorySnapshot =
  | {
      mode: "records";
      totalRecords: number;
      needsCheck: number;
      physicallyVerifiedCount: number;
      updatedToday: number;
      recent: DashboardInventoryItem[];
    }
  | {
      mode: "aggregate";
      activeHolders: number;
      totalActiveRecords: number;
      availableRecords: number;
      physicallyVerifiedCount: number;
    };

export type DashboardChartDay = {
  key: string;
  day: string;
  primary: number;
  secondary: number;
};

export type DashboardChartData = {
  title: string;
  meta: string;
  primaryLabel: string;
  secondaryLabel: string;
  primaryTotal: number;
  secondaryTotal: number;
  footnote: string;
  windowLabel: string;
  days: DashboardChartDay[];
};

export type DashboardOverviewDto = {
  role: SessionUser["role"];
  metrics: MetricCardItem[];
  recentRequests: DashboardRequestItem[] | null;
  verificationFeed: DashboardVerificationItem[];
  inventorySnapshot: DashboardInventorySnapshot;
  sourcingChart: DashboardChartData;
  reservations: SerializedReservation[];
};

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function utcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function shortDayLabel(date: Date): string {
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function build14DaySeries(
  now: Date,
  primaryDates: Date[],
  secondaryDates: Date[],
): { days: DashboardChartDay[]; primaryTotal: number; secondaryTotal: number } {
  const todayUtc = startOfUtcDay(now);
  const startUtc = new Date(todayUtc.getTime() - 13 * 24 * 60 * 60 * 1000);
  const buckets = new Map<string, DashboardChartDay>();
  const order: string[] = [];

  for (let i = 0; i < 14; i += 1) {
    const dayDate = new Date(startUtc.getTime() + i * 24 * 60 * 60 * 1000);
    const key = utcDayKey(dayDate);
    buckets.set(key, {
      key,
      day: shortDayLabel(dayDate),
      primary: 0,
      secondary: 0,
    });
    order.push(key);
  }

  let primaryTotal = 0;
  for (const d of primaryDates) {
    const bucket = buckets.get(utcDayKey(d));
    if (bucket) {
      bucket.primary += 1;
      primaryTotal += 1;
    }
  }

  let secondaryTotal = 0;
  for (const d of secondaryDates) {
    const bucket = buckets.get(utcDayKey(d));
    if (bucket) {
      bucket.secondary += 1;
      secondaryTotal += 1;
    }
  }

  return {
    days: order.map((k) => buckets.get(k)!),
    primaryTotal,
    secondaryTotal,
  };
}

export async function getDashboardOverview(
  db: PrismaClient,
  user: SessionUser,
  now: Date = new Date(),
): Promise<DashboardOverviewDto> {
  const todayStart = startOfUtcDay(now);
  const windowStart = new Date(todayStart.getTime() - 13 * 24 * 60 * 60 * 1000);
  const soonCutoff = new Date(now.getTime() + 10 * 60 * 1000);

  if (user.role === "HOLDER") {
    if (!user.holderId) {
      throw new Error("This holder account has no holder linked.");
    }
    const holderId = user.holderId;

    await Promise.all([
      expireOverdueReservations(db, { holderId }, now),
      expireOverdueVerifications(db, { holderId }, now),
    ]);

    const [
      holderItems,
      activeReservationAgg,
      expiringSoonCount,
      pendingVerifCount,
      respondedVerifCount,
      verifications,
      reservationsList,
      chartReservations,
      chartVerifications,
    ] = await Promise.all([
      db.inventoryItem.findMany({
        where: { holderId },
        select: {
          id: true,
          designation: true,
          manufacturer: true,
          binLocation: true,
          recordedQuantity: true,
          confirmedQuantity: true,
          physicallyVerifiedQuantity: true,
          reservedQuantity: true,
          recordedAt: true,
          lastVerifiedAt: true,
          updatedAt: true,
        },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      }),
      db.reservation.aggregate({
        where: { holderId, status: "ACTIVE" },
        _count: { id: true },
        _sum: { quantity: true },
      }),
      db.reservation.count({
        where: { holderId, status: "ACTIVE", expiresAt: { lte: soonCutoff } },
      }),
      db.verificationRequest.count({ where: { holderId, status: "PENDING" } }),
      db.verificationRequest.count({
        where: {
          holderId,
          status: { in: ["CONFIRMED", "PARTIALLY_AVAILABLE", "UNAVAILABLE", "NEEDS_CLARIFICATION"] },
        },
      }),
      db.verificationRequest.findMany({
        where: { holderId },
        select: {
          id: true,
          reference: true,
          requestId: true,
          status: true,
          requestedQuantity: true,
          confirmedQuantity: true,
          responseSource: true,
          requestedAt: true,
          respondedAt: true,
          request: { select: { reference: true, designation: true } },
          holder: { select: { code: true } },
        },
        orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
        take: 5,
      }),
      listReservations(db, { actor: user, page: 1, pageSize: 5, now, skipExpiry: true }),
      db.reservation.findMany({
        where: { holderId, createdAt: { gte: windowStart } },
        select: { createdAt: true },
      }),
      db.verificationRequest.findMany({
        where: { holderId, requestedAt: { gte: windowStart } },
        select: { requestedAt: true },
      }),
    ]);

    let needsCheck = 0;
    let physicallyVerifiedCount = 0;
    let updatedToday = 0;
    let totalReportedUnits = 0;

    const mappedItems: DashboardInventoryItem[] = holderItems.map((item) => {
      const freshness = freshnessOf(
        { recordedAt: item.recordedAt, lastVerifiedAt: item.lastVerifiedAt },
        now,
        DEFAULT_STALE_AFTER_DAYS,
      );
      if (freshness.stale) needsCheck += 1;
      if (item.physicallyVerifiedQuantity !== null) physicallyVerifiedCount += 1;
      if (item.updatedAt >= todayStart) updatedToday += 1;
      totalReportedUnits += item.recordedQuantity;
      return {
        id: item.id,
        designation: item.designation,
        manufacturer: item.manufacturer,
        binLocation: item.binLocation,
        reportedQuantity: item.recordedQuantity,
        physicallyVerifiedQuantity: item.physicallyVerifiedQuantity,
        reservedQuantity: item.reservedQuantity,
        remainingReservableQuantity: Math.max(
          0,
          item.confirmedQuantity - item.reservedQuantity,
        ),
        updatedAt: item.updatedAt.toISOString(),
        stale: freshness.stale,
      };
    });

    const activeCount = activeReservationAgg._count.id;
    const heldUnits = activeReservationAgg._sum.quantity ?? 0;

    const series = build14DaySeries(
      now,
      chartReservations.map((r) => r.createdAt),
      chartVerifications.map((v) => v.requestedAt),
    );

    return {
      role: user.role,
      metrics: [
        {
          label: "Inventory records",
          value: pad2(holderItems.length),
          meta: `${totalReportedUnits} reported units`,
          trend: `${needsCheck} need physical check`,
          accent: true,
        },
        {
          label: "Incoming holds",
          value: pad2(activeCount),
          meta: `${heldUnits} pcs reserved`,
          trend: `${expiringSoonCount} expire under 10 min`,
        },
        {
          label: "Physically verified",
          value: pad2(physicallyVerifiedCount),
          meta: "Explicit shelf counts only",
          trend: `${updatedToday} updated today`,
        },
        {
          label: "Verification checks",
          value: pad2(pendingVerifCount + respondedVerifCount),
          meta: `${pendingVerifCount} pending · ${respondedVerifCount} answered`,
          trend: "Telegram not connected",
        },
      ],
      recentRequests: null,
      verificationFeed: verifications.map((v) => ({
        id: v.id,
        reference: v.reference,
        requestId: v.requestId,
        requestReference: v.request.reference,
        designation: v.request.designation,
        holderCode: v.holder.code,
        status: v.status,
        requestedQuantity: v.requestedQuantity,
        confirmedQuantity: v.confirmedQuantity,
        responseSource: v.responseSource,
        timestamp: (v.respondedAt ?? v.requestedAt).toISOString(),
      })),
      inventorySnapshot: {
        mode: "records",
        totalRecords: holderItems.length,
        needsCheck,
        physicallyVerifiedCount,
        updatedToday,
        recent: mappedItems.slice(0, 4),
      },
      sourcingChart: {
        title: "Holder reservation & verification activity",
        meta: "Last 14 days (UTC) · your holder only",
        primaryLabel: "Reservations",
        secondaryLabel: "Verification checks",
        primaryTotal: series.primaryTotal,
        secondaryTotal: series.secondaryTotal,
        footnote: "Derived from PostgreSQL records for your linked holder.",
        windowLabel: `${shortDayLabel(windowStart)} – ${shortDayLabel(todayStart)}`,
        days: series.days,
      },
      reservations: reservationsList.items,
    };
  }

  // ENGINEER or ADMIN / COORDINATOR
  const isEngineer = user.role === "ENGINEER";
  const isCoordinator = user.role === "COORDINATOR";
  const isAdmin = user.role === "ADMIN";
  const reqScope: Prisma.SpareRequestWhereInput = isEngineer
    ? { requesterId: user.id }
    : {};
  const resvScope: Prisma.ReservationWhereInput = isEngineer
    ? { engineerId: user.id }
    : {};
  const verifScope: Prisma.VerificationRequestWhereInput = isEngineer
    ? { request: { requesterId: user.id } }
    : {};

  await Promise.all([
    expireOverdueReservations(db, isEngineer ? { engineerId: user.id } : {}, now),
    expireOverdueVerifications(db, {}, now),
  ]);

  const [
    openRequestCount,
    lineStoppedCount,
    todayRequestCount,
    activeResvAgg,
    expiringSoonCount,
    pendingVerifCount,
    respondedVerifCount,
    recentRequestsRaw,
    verifications,
    reservationsList,
    chartRequests,
    chartReservations,
    activeHoldersCount,
    activeInventoryStats,
    recentNetworkItems,
  ] = await Promise.all([
    db.spareRequest.count({
      where: {
        ...reqScope,
        status: { in: ["DRAFT", "SOURCING", "VERIFYING", "RESERVED"] },
      },
    }),
    db.spareRequest.count({
      where: {
        ...reqScope,
        status: { in: ["DRAFT", "SOURCING", "VERIFYING", "RESERVED"] },
        urgency: "LINE_STOPPED",
      },
    }),
    db.spareRequest.count({
      where: { ...reqScope, createdAt: { gte: todayStart } },
    }),
    db.reservation.aggregate({
      where: { ...resvScope, status: "ACTIVE" },
      _count: { id: true },
      _sum: { quantity: true },
    }),
    db.reservation.count({
      where: { ...resvScope, status: "ACTIVE", expiresAt: { lte: soonCutoff } },
    }),
    db.verificationRequest.count({ where: { ...verifScope, status: "PENDING" } }),
    db.verificationRequest.count({
      where: {
        ...verifScope,
        status: {
          in: ["CONFIRMED", "PARTIALLY_AVAILABLE", "UNAVAILABLE", "NEEDS_CLARIFICATION"],
        },
      },
    }),
    isAdmin ? db.spareRequest.findMany({
      where: reqScope,
      select: {
        id: true,
        reference: true,
        designation: true,
        manufacturer: true,
        quantity: true,
        urgency: true,
        status: true,
        machineLine: true,
        updatedAt: true,
        _count: { select: { reservations: true, verifications: true } },
        reservations: {
          where: { status: "ACTIVE" },
          select: { id: true },
        },
        verifications: {
          select: { status: true },
          orderBy: { requestedAt: "desc" },
          take: 1,
        },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: 5,
    }) : isCoordinator ? Promise.resolve([]) : db.spareRequest.findMany({
      where: reqScope,
      select: {
        id: true,
        reference: true,
        designation: true,
        manufacturer: true,
        quantity: true,
        urgency: true,
        status: true,
        machineLine: true,
        updatedAt: true,
        _count: { select: { reservations: true, verifications: true } },
        reservations: {
          where: { status: "ACTIVE" },
          select: { id: true },
        },
        verifications: {
          select: { status: true },
          orderBy: { requestedAt: "desc" },
          take: 1,
        },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: 5,
    }),
    db.verificationRequest.findMany({
      where: verifScope,
      select: {
        id: true,
        reference: true,
        requestId: true,
        status: true,
        requestedQuantity: true,
        confirmedQuantity: true,
        responseSource: true,
        requestedAt: true,
        respondedAt: true,
        request: { select: { reference: true, designation: true } },
        holder: { select: { code: true } },
      },
      orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
      take: 5,
    }),
    listReservations(db, { actor: user, page: 1, pageSize: 5, now, skipExpiry: true }),
    db.spareRequest.findMany({
      where: { ...reqScope, createdAt: { gte: windowStart } },
      select: { createdAt: true },
    }),
    db.reservation.findMany({
      where: { ...resvScope, createdAt: { gte: windowStart } },
      select: { createdAt: true },
    }),
    db.holder.count({ where: { active: true } }),
    db.$queryRaw<
      {
        totalRecords: number;
        availableRecords: number;
        physicallyVerifiedRecords: number;
        staleRecords: number;
        updatedToday: number;
      }[]
    >`
      SELECT COUNT(*)::int AS "totalRecords",
             COUNT(*) FILTER (WHERE (i."confirmedQuantity" - i."reservedQuantity") > 0)::int AS "availableRecords",
             COUNT(*) FILTER (WHERE i."physicallyVerifiedQuantity" IS NOT NULL)::int AS "physicallyVerifiedRecords",
             COUNT(*) FILTER (
               WHERE i."lastVerifiedAt" IS NULL
                  OR i."lastVerifiedAt" <= ${new Date(now.getTime() - (DEFAULT_STALE_AFTER_DAYS + 1) * 24 * 60 * 60 * 1000)}
             )::int AS "staleRecords",
             COUNT(*) FILTER (WHERE i."updatedAt" >= ${todayStart})::int AS "updatedToday"
      FROM "InventoryItem" i
      INNER JOIN "Holder" h ON h."id" = i."holderId"
      WHERE h."active" = true
    `,
    !isAdmin
      ? Promise.resolve([])
      : db.inventoryItem.findMany({
          where: { holder: { active: true } },
          select: {
            id: true,
            designation: true,
            manufacturer: true,
            binLocation: true,
            recordedQuantity: true,
            confirmedQuantity: true,
            physicallyVerifiedQuantity: true,
            reservedQuantity: true,
            recordedAt: true,
            lastVerifiedAt: true,
            updatedAt: true,
          },
          orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
          take: 4,
        }),
  ]);

  const invStats = activeInventoryStats[0];
  const totalActiveRecords = invStats?.totalRecords ?? 0;
  const availableRecords = invStats?.availableRecords ?? 0;
  const physicallyVerifiedRecords = invStats?.physicallyVerifiedRecords ?? 0;
  const staleNetworkRecords = invStats?.staleRecords ?? 0;
  const updatedTodayNetwork = invStats?.updatedToday ?? 0;

  const activeHoldCount = activeResvAgg._count.id;
  const activeHeldUnits = activeResvAgg._sum.quantity ?? 0;

  const series = build14DaySeries(
    now,
    chartRequests.map((r) => r.createdAt),
    chartReservations.map((r) => r.createdAt),
  );

  const inventorySnapshot: DashboardInventorySnapshot = !isAdmin
    ? {
        mode: "aggregate",
        activeHolders: activeHoldersCount,
        totalActiveRecords,
        availableRecords,
        physicallyVerifiedCount: physicallyVerifiedRecords,
      }
    : {
        mode: "records",
        totalRecords: totalActiveRecords,
        needsCheck: staleNetworkRecords,
        physicallyVerifiedCount: physicallyVerifiedRecords,
        updatedToday: updatedTodayNetwork,
        recent: recentNetworkItems.map((item) => {
          const f = freshnessOf(
            { recordedAt: item.recordedAt, lastVerifiedAt: item.lastVerifiedAt },
            now,
            DEFAULT_STALE_AFTER_DAYS,
          );
          return {
            id: item.id,
            designation: item.designation,
            manufacturer: item.manufacturer,
            binLocation: item.binLocation,
            reportedQuantity: item.recordedQuantity,
            physicallyVerifiedQuantity: item.physicallyVerifiedQuantity,
            reservedQuantity: item.reservedQuantity,
            remainingReservableQuantity: Math.max(
              0,
              item.confirmedQuantity - item.reservedQuantity,
            ),
            updatedAt: item.updatedAt.toISOString(),
            stale: f.stale,
          };
        }),
      };

  return {
    role: user.role,
    metrics: [
      {
        label: isEngineer ? "My open requests" : "Open requests",
        value: pad2(openRequestCount),
        meta: `${lineStoppedCount} line stopped`,
        trend: `${todayRequestCount} created today`,
        accent: true,
      },
      {
        label: isEngineer ? "My active holds" : "Active reservations",
        value: pad2(activeHoldCount),
        meta: `${activeHeldUnits} pcs held (30 min)`,
        trend: `${expiringSoonCount} expire under 10 min`,
      },
      {
        label: "Verification checks",
        value: pad2(pendingVerifCount + respondedVerifCount),
        meta: `${pendingVerifCount} pending · ${respondedVerifCount} answered`,
        trend: "In-app + optional Telegram",
      },
      {
        label: "Available stock items",
        value: pad2(availableRecords),
        meta: `${activeHoldersCount} active holders`,
        trend: `${physicallyVerifiedRecords} physically verified`,
      },
    ],
    recentRequests: recentRequestsRaw.map((r) => ({
      id: r.id,
      reference: r.reference,
      designation: r.designation,
      manufacturer: r.manufacturer,
      quantity: r.quantity,
      urgency: r.urgency,
      status: r.status,
      machineLine: r.machineLine,
      updatedAt: r.updatedAt.toISOString(),
      reservationCount: r._count.reservations,
      activeReservationCount: r.reservations.length,
      verificationCount: r._count.verifications,
      latestVerificationStatus: r.verifications[0]?.status ?? null,
    })),
    verificationFeed: verifications.map((v) => ({
      id: v.id,
      reference: v.reference,
      requestId: v.requestId,
      requestReference: v.request.reference,
      designation: v.request.designation,
      holderCode: v.holder.code,
      status: v.status,
      requestedQuantity: v.requestedQuantity,
      confirmedQuantity: v.confirmedQuantity,
      responseSource: v.responseSource,
      timestamp: (v.respondedAt ?? v.requestedAt).toISOString(),
    })),
    inventorySnapshot,
    sourcingChart: {
      title: isEngineer ? "My sourcing & reservation activity" : "Sourcing & reservation activity",
      meta: isEngineer
        ? "Last 14 days (UTC) · your requests & holds"
        : "Last 14 days (UTC) · all requests & holds",
      primaryLabel: "Requests",
      secondaryLabel: "Reservations",
      primaryTotal: series.primaryTotal,
      secondaryTotal: series.secondaryTotal,
      footnote: "Derived from PostgreSQL records. Zero demo data.",
      windowLabel: `${shortDayLabel(windowStart)} – ${shortDayLabel(todayStart)}`,
      days: series.days,
    },
    reservations: reservationsList.items,
  };
}

// ------------------------------------------------------------ Activity Log ---

export type ActivityGroup =
  | "all"
  | "verification"
  | "reservations"
  | "requests"
  | "inventory";

export type ActivityItemDto = {
  id: string;
  action: string;
  group: Exclude<ActivityGroup, "all">;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: string;
  reference: string | null;
  requestId: string | null;
  requestReference: string | null;
  holderCode: string | null;
};

export function activityGroupForAction(
  action: string,
): Exclude<ActivityGroup, "all"> {
  if (action.startsWith("reservation.")) return "reservations";
  if (action.startsWith("verification.") || action === "inventory.telegram.verified") {
    return "verification";
  }
  if (action.startsWith("request.")) return "requests";
  return "inventory";
}

function actionPrefixesForGroup(group: ActivityGroup): string[] | null {
  switch (group) {
    case "reservations":
      return ["reservation."];
    case "verification":
      return ["verification.", "inventory.telegram."];
    case "requests":
      return ["request."];
    case "inventory":
      return ["inventory.", "holder."];
    case "all":
      return null;
  }
}

export async function listScopedActivity(
  db: PrismaClient,
  user: SessionUser,
  options: { page?: number; pageSize?: number; group?: ActivityGroup } = {},
) {
  const page = options.page ?? 1;
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 25));
  const group = options.group ?? "all";

  let scopeFilter: Prisma.AuditLogWhereInput | null = null;

  if (user.role === "ENGINEER") {
    const [reqs, resvs, verifs] = await Promise.all([
      db.spareRequest.findMany({
        where: { requesterId: user.id },
        select: { id: true },
        take: 250,
      }),
      db.reservation.findMany({
        where: { engineerId: user.id },
        select: { id: true },
        take: 250,
      }),
      db.verificationRequest.findMany({
        where: { request: { requesterId: user.id } },
        select: { id: true },
        take: 250,
      }),
    ]);

    const reqIds = reqs.map((r) => r.id);
    const resvIds = resvs.map((r) => r.id);
    const verifIds = verifs.map((v) => v.id);

    scopeFilter = {
      OR: [
        { actorId: user.id },
        ...(reqIds.length > 0
          ? [{ entityType: "SpareRequest", entityId: { in: reqIds } }]
          : []),
        ...(resvIds.length > 0
          ? [{ entityType: "Reservation", entityId: { in: resvIds } }]
          : []),
        ...(verifIds.length > 0
          ? [{ entityType: "VerificationRequest", entityId: { in: verifIds } }]
          : []),
      ],
    };
  } else if (user.role === "HOLDER") {
    if (!user.holderId) {
      return {
        items: [] as ActivityItemDto[],
        meta: { page, pageSize, total: 0, totalPages: 1, group },
      };
    }
    const holderId = user.holderId;
    const [items, batches, resvs, verifs] = await Promise.all([
      db.inventoryItem.findMany({
        where: { holderId },
        select: { id: true },
        take: 300,
      }),
      db.inventoryImportBatch.findMany({
        where: { holderId },
        select: { id: true },
        take: 100,
      }),
      db.reservation.findMany({
        where: { holderId },
        select: { id: true },
        take: 250,
      }),
      db.verificationRequest.findMany({
        where: { holderId },
        select: { id: true },
        take: 250,
      }),
    ]);

    const itemIds = items.map((i) => i.id);
    const batchIds = batches.map((b) => b.id);
    const resvIds = resvs.map((r) => r.id);
    const verifIds = verifs.map((v) => v.id);

    scopeFilter = {
      OR: [
        { actorId: user.id },
        { entityType: "Holder", entityId: holderId },
        ...(itemIds.length > 0
          ? [{ entityType: "InventoryItem", entityId: { in: itemIds } }]
          : []),
        ...(batchIds.length > 0
          ? [{ entityType: "InventoryImportBatch", entityId: { in: batchIds } }]
          : []),
        ...(resvIds.length > 0
          ? [{ entityType: "Reservation", entityId: { in: resvIds } }]
          : []),
        ...(verifIds.length > 0
          ? [{ entityType: "VerificationRequest", entityId: { in: verifIds } }]
          : []),
      ],
    };
  } else if (user.role !== "ADMIN" && user.role !== "COORDINATOR") {
    return {
      items: [] as ActivityItemDto[],
      meta: { page, pageSize, total: 0, totalPages: 1, group },
    };
  }

  const prefixes = actionPrefixesForGroup(group);
  const groupFilter: Prisma.AuditLogWhereInput | null = prefixes
    ? {
        AND: [
          { OR: prefixes.map((prefix) => ({ action: { startsWith: prefix } })) },
          ...(group === "inventory"
            ? [{ action: { not: "inventory.telegram.verified" } }]
            : []),
        ],
      }
    : null;

  const filters = [scopeFilter, groupFilter].filter(
    (entry): entry is Prisma.AuditLogWhereInput => entry !== null,
  );
  const where: Prisma.AuditLogWhereInput =
    filters.length > 0 ? { AND: filters } : {};

  const [total, rows] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({
      where,
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        summary: true,
        metadata: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const mapped: ActivityItemDto[] = rows.map((row) => {
    const meta =
      row.metadata && typeof row.metadata === "object"
        ? (row.metadata as Record<string, unknown>)
        : {};
    return {
      id: row.id,
      action: row.action,
      group: activityGroupForAction(row.action),
      entityType: row.entityType,
      entityId: row.entityId,
      summary: row.summary,
      createdAt: row.createdAt.toISOString(),
      reference: typeof meta.reference === "string" ? meta.reference : null,
      requestId:
        row.entityType === "SpareRequest"
          ? row.entityId
          : typeof meta.requestId === "string"
            ? meta.requestId
            : null,
      requestReference:
        typeof meta.requestReference === "string" ? meta.requestReference : null,
      holderCode: typeof meta.holderCode === "string" ? meta.holderCode : null,
    };
  });

  return {
    items: mapped,
    meta: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      group,
    },
  };
}
