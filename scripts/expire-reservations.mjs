#!/usr/bin/env node
// Supplementary standalone reservation expiry runner.
//
// Usage (cron / systemd / scheduled worker):
//   node scripts/expire-reservations.mjs
//
// Transactional expiry during allocation, matching, cancellation, and listing
// already guarantees stock consistency; this script ensures overdue holds are
// marked EXPIRED promptly even during idle periods when nobody opens the UI.

import { PrismaClient } from "@prisma/client";

try {
  process.loadEnvFile(".env");
} catch {
  // Environment variables may come from the host process.
}

const db = new PrismaClient({
  datasourceUrl: process.env.DATABASE_URL,
  log: [],
});

async function main() {
  const now = new Date();
  const candidates = await db.reservation.findMany({
    where: { status: "ACTIVE", expiresAt: { lte: now } },
    select: { inventoryItemId: true },
    distinct: ["inventoryItemId"],
  });

  if (candidates.length === 0) {
    console.log(JSON.stringify({ expiredCount: 0, releasedQuantity: 0, ranAt: now.toISOString() }));
    return;
  }

  let expiredCount = 0;
  let releasedQuantity = 0;
  const itemIds = candidates.map((c) => c.inventoryItemId).sort((a, b) => a.localeCompare(b));

  for (const itemId of itemIds) {
    const result = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "InventoryItem" WHERE "id" = ${itemId} FOR UPDATE`;
      const overdue = await tx.$queryRaw`
        SELECT "id", "reference", "requestId", "engineerId", "holderId", "quantity", "expiresAt"
        FROM "Reservation"
        WHERE "inventoryItemId" = ${itemId}
          AND "status" = 'ACTIVE'::"ReservationStatus"
          AND "expiresAt" <= ${now}
        ORDER BY "createdAt" ASC, "id" ASC
        FOR UPDATE
      `;

      let count = 0;
      let released = 0;
      for (const row of overdue) {
        const updated = await tx.reservation.updateMany({
          where: { id: row.id, status: "ACTIVE", stockReleasedAt: null },
          data: { status: "EXPIRED", expiredAt: now, releasedAt: now, stockReleasedAt: now },
        });
        if (updated.count !== 1) continue;
        count += 1;
        released += row.quantity;
        await tx.auditLog.create({
          data: {
            action: "reservation.expired",
            entityType: "Reservation",
            entityId: row.id,
            actorId: null,
            summary: `Reservation ${row.reference} expired after its hold window; ${row.quantity} pcs released.`,
            metadata: {
              reservationId: row.id,
              reference: row.reference,
              requestId: row.requestId,
              engineerId: row.engineerId,
              holderId: row.holderId,
              inventoryItemId: itemId,
              quantityReleased: row.quantity,
              expiresAt: new Date(row.expiresAt).toISOString(),
              expiredAt: now.toISOString(),
            },
          },
        });
      }

      if (released > 0) {
        await tx.$executeRaw`
          UPDATE "InventoryItem"
          SET "reservedQuantity" = GREATEST(0, "reservedQuantity" - ${released}),
              "updatedAt" = ${now}
          WHERE "id" = ${itemId}
        `;
      }
      return { count, released };
    });

    expiredCount += result.count;
    releasedQuantity += result.released;
  }

  console.log(JSON.stringify({ expiredCount, releasedQuantity, ranAt: now.toISOString() }));
}

main()
  .catch((error) => {
    console.error("Failed to expire reservations:", error?.message ?? error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
