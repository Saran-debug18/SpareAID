import type { PrismaClient } from "@prisma/client";
import type { SessionUser } from "../auth-profile.ts";
import { expireOverdueReservations } from "../reservations/service.ts";
import type { MatchesDto } from "./dto.ts";
import {
  createPrismaMatchRepository,
  matchRequestSelect,
} from "./prisma-repository.ts";
import {
  createMatchService,
  DEFAULT_STALE_AFTER_DAYS,
} from "./service.ts";

export type AuthorizedMatchesOutcome =
  | { ok: true; data: MatchesDto }
  | {
      ok: false;
      status: number;
      code: "FORBIDDEN" | "NOT_FOUND";
      message: string;
    };

/**
 * Authorize a signed-in user for a request's matches, expire overdue holds,
 * and return the classified MA-1.2 MatchesDto. Shared by API & SSR page.
 */
export async function getAuthorizedMatches(
  db: PrismaClient,
  user: SessionUser,
  requestId: string,
  options: { staleAfterDays?: number } = {},
): Promise<AuthorizedMatchesOutcome> {
  if (user.role !== "ENGINEER" && user.role !== "ADMIN") {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "Only engineer and administrator accounts can access request matching.",
    };
  }

  const req = await db.spareRequest.findUnique({
    where: { id: requestId },
    select: { ...matchRequestSelect, requesterId: true },
  });
  if (!req) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      message: "No spare request exists with this id.",
    };
  }
  if (user.role === "ENGINEER" && req.requesterId !== user.id) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "An engineer can only access its own requests.",
    };
  }

  await expireOverdueReservations(db);
  const service = createMatchService(createPrismaMatchRepository(db), {
    staleAfterDays: options.staleAfterDays ?? DEFAULT_STALE_AFTER_DAYS,
  });
  const data = await service.getMatches(requestId, { request: req });
  return { ok: true, data };
}
