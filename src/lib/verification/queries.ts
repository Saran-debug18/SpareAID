import type { PrismaClient } from "@prisma/client";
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
