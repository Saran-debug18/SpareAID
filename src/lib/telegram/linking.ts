import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { TelegramLinkConfig } from "./config.ts";

/**
 * Telegram account linking helpers.
 *
 * The raw token is returned once to the authenticated holder. Only a SHA-256
 * hash is stored, so a database read cannot reveal a usable link code.
 */

export const TELEGRAM_LINK_TOKEN_BYTES = 24;

/** Telegram deep-link payloads are limited to 64 characters. */
export function createRawTelegramLinkToken(): string {
  return randomBytes(TELEGRAM_LINK_TOKEN_BYTES).toString("base64url");
}

export function hashTelegramLinkToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function buildTelegramDeepLink(
  botUsername: string | null,
  token: string,
): string | null {
  if (!botUsername) return null;
  return `https://t.me/${botUsername}?start=${token}`;
}

export class TelegramLinkRateLimitError extends Error {
  constructor() {
    super("Too many Telegram link codes were created. Wait a few minutes and try again.");
    this.name = "TelegramLinkRateLimitError";
  }
}

export type CreatedTelegramLink = {
  token: string;
  tokenId: string;
  expiresAt: Date;
  deepLink: string | null;
  botUsername: string | null;
};

export async function createTelegramLinkToken(
  db: PrismaClient,
  params: {
    holderId: string;
    userId: string;
    config: TelegramLinkConfig;
    now?: Date;
  },
): Promise<CreatedTelegramLink> {
  const now = params.now ?? new Date();
  const tenMinutesAgo = new Date(now.getTime() - 10 * 60 * 1000);

  const recent = await db.telegramLinkToken.count({
    where: {
      createdById: params.userId,
      createdAt: { gte: tenMinutesAgo },
    },
  });
  if (recent >= params.config.linkTokensPerTenMinutes) {
    throw new TelegramLinkRateLimitError();
  }

  const token = createRawTelegramLinkToken();
  const tokenHash = hashTelegramLinkToken(token);
  const expiresAt = new Date(
    now.getTime() + params.config.linkTtlMinutes * 60 * 1000,
  );

  const row = await db.telegramLinkToken.create({
    data: {
      holderId: params.holderId,
      createdById: params.userId,
      tokenHash,
      expiresAt,
    },
    select: { id: true },
  });

  await db.auditLog.create({
    data: {
      action: "telegram.link.token_created",
      entityType: "Holder",
      entityId: params.holderId,
      actorId: params.userId,
      summary: "Telegram account link code created.",
      metadata: {
        linkTokenId: row.id,
        holderId: params.holderId,
        expiresAt: expiresAt.toISOString(),
      },
    },
  });

  return {
    token,
    tokenId: row.id,
    expiresAt,
    deepLink: buildTelegramDeepLink(params.config.botUsername, token),
    botUsername: params.config.botUsername,
  };
}
