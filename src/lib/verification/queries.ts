import type { PrismaClient } from "@prisma/client";
import type { SessionUser } from "../auth.ts";
import {
  expireOverdueVerifications,
  serializeVerificationForEngineer,
  serializeVerificationForHolder,
  verificationInclude,
} from "./service.ts";

/** Holder verification list. Overdue pending requests are marked TIMED_OUT. */
export async function listHolderVerifications(
  db: PrismaClient,
  holderId: string,
  now: Date = new Date(),
) {
  await expireOverdueVerifications(db, { holderId }, now);
  const rows = await db.verificationRequest.findMany({
    where: { holderId },
    include: verificationInclude,
    orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
    take: 50,
  });
  return rows.map((row) => serializeVerificationForHolder(row, now));
}

/**
 * Role-scoped verification queue for the signed-in user.
 *
 * - HOLDER: only its own holder's checks (request owner details stay minimal).
 * - ENGINEER: only checks created for its own spare requests.
 * - ADMIN / COORDINATOR: all checks across the network.
 */
export async function listScopedVerifications(
  db: PrismaClient,
  user: SessionUser,
  now: Date = new Date(),
) {
  if (user.role === "HOLDER") {
    if (!user.holderId) return [];
    return listHolderVerifications(db, user.holderId, now);
  }

  if (user.role === "ENGINEER") {
    await expireOverdueVerifications(db, {}, now);
    const rows = await db.verificationRequest.findMany({
      where: { request: { requesterId: user.id } },
      include: verificationInclude,
      orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
      take: 50,
    });
    return rows.map((row) => serializeVerificationForEngineer(row, now, "ENGINEER"));
  }

  await expireOverdueVerifications(db, {}, now);
  const rows = await db.verificationRequest.findMany({
    include: verificationInclude,
    orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
    take: 50,
  });
  return rows.map((row) => serializeVerificationForEngineer(row, now, user.role === "ADMIN" || user.role === "COORDINATOR" ? user.role : "ENGINEER"));
}

/** Verification list for one request, for the owning engineer or an admin. */
export async function listRequestVerifications(
  db: PrismaClient,
  requestId: string,
  now: Date = new Date(),
) {
  await expireOverdueVerifications(db, { requestId }, now);
  const rows = await db.verificationRequest.findMany({
    where: { requestId },
    include: verificationInclude,
    orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
  });
  return rows.map((row) => serializeVerificationForEngineer(row, now));
}

/** Minimal, non-private Telegram connection state for a holder. */
export async function getHolderTelegramConnection(
  db: PrismaClient,
  holderId: string,
) {
  const link = await db.telegramAccountLink.findUnique({
    where: { holderId },
    select: {
      telegramUsername: true,
      telegramDisplayName: true,
      linkedAt: true,
    },
  });
  return link
    ? {
        connected: true as const,
        telegramUsername: link.telegramUsername,
        telegramDisplayName: link.telegramDisplayName,
        linkedAt: link.linkedAt.toISOString(),
      }
    : {
        connected: false as const,
        telegramUsername: null,
        telegramDisplayName: null,
        linkedAt: null,
      };
}
