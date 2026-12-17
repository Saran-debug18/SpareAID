import type { Prisma, PrismaClient, TelegramOutboxStatus } from "@prisma/client";
import {
  sendTelegramMessageWithRetry,
  TelegramApiError,
  TelegramDeliveryError,
  type TelegramInlineKeyboard,
} from "./client.ts";
import {
  getTelegramConfig,
  TelegramConfigError,
  type TelegramConfig,
} from "./config.ts";

const OUTBOX_TX_OPTIONS = { maxWait: 15_000, timeout: 15_000 } as const;
const STALE_PROCESSING_MS = 60_000;

export type TelegramOutboxPayload = {
  text: string;
  replyMarkup?: { inline_keyboard: TelegramInlineKeyboard };
};

export type EnqueueTelegramOutboxInput = {
  verificationRequestId: string;
  verificationMessageId?: string | null;
  holderId: string;
  chatId: string;
  kind: "VERIFICATION_REQUEST" | "OUTBOUND_MESSAGE" | "STATUS_UPDATE";
  idempotencyKey: string;
  payload: TelegramOutboxPayload;
  maxAttempts?: number;
  now?: Date;
};

export type OutboxFlushSummary = {
  attempted: number;
  sent: number;
  retrying: number;
  failed: number;
  skippedNoConfig: boolean;
};

export function optionalTelegramConfigForOutbox(): TelegramConfig | null {
  try {
    return getTelegramConfig();
  } catch (error) {
    if (error instanceof TelegramConfigError) return null;
    throw error;
  }
}

export function computeOutboxBackoffMs(attempts: number): number {
  const step = Math.max(0, attempts - 1);
  return Math.min(300_000, 15_000 * 2 ** step);
}

function sanitizeErrorMessage(error: unknown, botToken?: string): string {
  let raw = "Telegram delivery failed.";
  if (error instanceof TelegramApiError) {
    raw = error.message;
  } else if (error instanceof TelegramDeliveryError) {
    raw = error.message;
  } else if (error instanceof Error && error.message) {
    raw = `${error.name}: ${error.message}`;
  }
  const cleaned = botToken ? raw.replaceAll(botToken, "[redacted]") : raw;
  return cleaned.slice(0, 240);
}

/**
 * Enqueue a Telegram delivery inside the same DB transaction as the business
 * change or timeline message. Uses `idempotencyKey` so duplicate writes cannot
 * enqueue duplicate outbound deliveries.
 */
export async function enqueueTelegramOutboxTx(
  tx: Prisma.TransactionClient,
  input: EnqueueTelegramOutboxInput,
) {
  const now = input.now ?? new Date();
  return tx.telegramOutbox.upsert({
    where: { idempotencyKey: input.idempotencyKey },
    create: {
      verificationRequestId: input.verificationRequestId,
      verificationMessageId: input.verificationMessageId ?? null,
      holderId: input.holderId,
      chatId: input.chatId,
      kind: input.kind,
      idempotencyKey: input.idempotencyKey,
      payload: input.payload as unknown as Prisma.InputJsonValue,
      status: "PENDING",
      attempts: 0,
      maxAttempts: Math.max(1, input.maxAttempts ?? 5),
      nextAttemptAt: now,
    },
    update: {},
  });
}

function parseOutboxPayload(payload: unknown): TelegramOutboxPayload | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const obj = payload as Record<string, unknown>;
  if (typeof obj.text !== "string" || !obj.text.trim()) return null;
  const replyMarkup =
    obj.replyMarkup &&
    typeof obj.replyMarkup === "object" &&
    !Array.isArray(obj.replyMarkup) &&
    Array.isArray((obj.replyMarkup as Record<string, unknown>).inline_keyboard)
      ? (obj.replyMarkup as { inline_keyboard: TelegramInlineKeyboard })
      : undefined;
  return { text: obj.text, ...(replyMarkup ? { replyMarkup } : {}) };
}

type ClaimedJob = {
  id: string;
  verificationRequestId: string;
  verificationMessageId: string | null;
  holderId: string;
  chatId: string;
  kind: string;
  payload: unknown;
  attempts: number;
  maxAttempts: number;
};

async function claimDueOutboxJobs(
  db: PrismaClient,
  options: {
    outboxId?: string;
    verificationRequestId?: string;
    limit: number;
    ignoreBackoff: boolean;
    includeFailed: boolean;
    now: Date;
  },
): Promise<ClaimedJob[]> {
  const staleCutoff = new Date(options.now.getTime() - STALE_PROCESSING_MS);
  const allowedStatuses: TelegramOutboxStatus[] = options.includeFailed
    ? ["PENDING", "FAILED"]
    : ["PENDING"];

  return db.$transaction(async (tx) => {
    const candidates = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "TelegramOutbox"
      WHERE (
        (
          "status"::text = ANY(${allowedStatuses})
          AND (${options.ignoreBackoff}::boolean OR "nextAttemptAt" <= ${options.now})
        )
        OR (
          "status" = 'PROCESSING'::"TelegramOutboxStatus"
          AND "lockedAt" IS NOT NULL
          AND "lockedAt" <= ${staleCutoff}
        )
      )
      AND (${options.outboxId ?? null}::text IS NULL OR "id" = ${options.outboxId ?? null})
      AND (${options.verificationRequestId ?? null}::text IS NULL OR "verificationRequestId" = ${options.verificationRequestId ?? null})
      AND ("attempts" < "maxAttempts" OR ${options.includeFailed}::boolean)
      ORDER BY "nextAttemptAt" ASC, "createdAt" ASC
      LIMIT ${options.limit}
      FOR UPDATE SKIP LOCKED
    `;

    if (candidates.length === 0) return [];
    const ids = candidates.map((c) => c.id);

    await tx.telegramOutbox.updateMany({
      where: { id: { in: ids } },
      data: {
        status: "PROCESSING",
        lockedAt: options.now,
      },
    });

    return tx.telegramOutbox.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        verificationRequestId: true,
        verificationMessageId: true,
        holderId: true,
        chatId: true,
        kind: true,
        payload: true,
        attempts: true,
        maxAttempts: true,
      },
    });
  }, OUTBOX_TX_OPTIONS);
}

/**
 * Flush pending (or targeted) TelegramOutbox jobs.
 * Never throws on Telegram API errors; records bounded retry state and updates
 * the corresponding VerificationMessage / VerificationRequest / AuditLog.
 */
export async function flushTelegramOutbox(
  db: PrismaClient,
  options: {
    outboxId?: string;
    verificationRequestId?: string;
    limit?: number;
    config?: TelegramConfig | null;
    ignoreBackoff?: boolean;
    includeFailed?: boolean;
    immediateAttempts?: number;
    now?: Date;
  } = {},
): Promise<OutboxFlushSummary> {
  const now = options.now ?? new Date();
  const config =
    options.config !== undefined ? options.config : optionalTelegramConfigForOutbox();

  if (!config) {
    return {
      attempted: 0,
      sent: 0,
      retrying: 0,
      failed: 0,
      skippedNoConfig: true,
    };
  }

  const jobs = await claimDueOutboxJobs(db, {
    outboxId: options.outboxId,
    verificationRequestId: options.verificationRequestId,
    limit: Math.max(1, Math.min(50, options.limit ?? 10)),
    ignoreBackoff: options.ignoreBackoff ?? Boolean(options.outboxId),
    includeFailed: options.includeFailed ?? false,
    now,
  });

  const summary: OutboxFlushSummary = {
    attempted: 0,
    sent: 0,
    retrying: 0,
    failed: 0,
    skippedNoConfig: false,
  };

  for (const job of jobs) {
    const parsedPayload = parseOutboxPayload(job.payload);
    if (!parsedPayload) {
      await db.telegramOutbox.update({
        where: { id: job.id },
        data: {
          status: "CANCELLED",
          lockedAt: null,
          lastError: "Invalid outbox payload.",
        },
      });
      continue;
    }

    const remainingBudget = Math.max(1, job.maxAttempts - job.attempts);
    const maxTries = Math.min(
      remainingBudget,
      Math.max(1, options.immediateAttempts ?? 1),
    );

    summary.attempted += 1;
    try {
      const delivery = await sendTelegramMessageWithRetry(
        config,
        {
          chatId: job.chatId,
          text: parsedPayload.text,
          replyMarkup: parsedPayload.replyMarkup,
        },
        { maxAttempts: maxTries },
      );

      const sentAt = new Date();
      await db.$transaction(async (tx) => {
        await tx.telegramOutbox.update({
          where: { id: job.id },
          data: {
            status: "SENT",
            attempts: { increment: delivery.attempts },
            lockedAt: null,
            sentAt,
            externalMessageId: delivery.messageId,
            lastError: null,
          },
        });

        if (job.verificationMessageId) {
          const existingMsg = await tx.verificationMessage.findUnique({
            where: { id: job.verificationMessageId },
            select: { metadata: true },
          });
          const nextMeta =
            existingMsg?.metadata &&
            typeof existingMsg.metadata === "object" &&
            !Array.isArray(existingMsg.metadata)
              ? { ...(existingMsg.metadata as Record<string, unknown>) }
              : {};
          delete nextMeta.deliveryError;
          nextMeta.telegramDeliveryAttempts = job.attempts + delivery.attempts;

          await tx.verificationMessage.update({
            where: { id: job.verificationMessageId },
            data: {
              deliveryStatus: "DELIVERED",
              externalMessageId: delivery.messageId,
              externalChatId: job.chatId,
              metadata: nextMeta as Prisma.InputJsonValue,
            },
          });
        }

        const vr = await tx.verificationRequest.findUnique({
          where: { id: job.verificationRequestId },
          select: { id: true, reference: true, requestId: true },
        });

        if (vr && job.kind === "VERIFICATION_REQUEST") {
          await tx.verificationRequest.update({
            where: { id: vr.id },
            data: {
              notificationStatus: "SENT",
              notificationAttempts: { increment: delivery.attempts },
              notificationMessageId: delivery.messageId,
              notificationChatId: job.chatId,
              notificationSentAt: sentAt,
              notificationError: null,
            },
          });
        }

        if (vr) {
          await tx.auditLog.create({
            data: {
              action:
                job.kind === "VERIFICATION_REQUEST"
                  ? "verification.notification.sent"
                  : "verification.message.delivered",
              entityType: "VerificationRequest",
              entityId: vr.id,
              actorId: null,
              summary:
                job.kind === "VERIFICATION_REQUEST"
                  ? `Telegram stock check ${vr.reference} delivered to chat ${job.chatId}.`
                  : `Telegram message delivered for verification ${vr.reference}.`,
              metadata: {
                outboxId: job.id,
                kind: job.kind,
                verificationRequestId: vr.id,
                reference: vr.reference,
                requestId: vr.requestId,
                holderId: job.holderId,
                messageId: delivery.messageId,
                attempts: job.attempts + delivery.attempts,
              },
            },
          });
        }
      }, OUTBOX_TX_OPTIONS);

      summary.sent += 1;
    } catch (error) {
      const attemptDelta =
        error instanceof TelegramDeliveryError ? error.attempts : 1;
      const newAttempts = job.attempts + attemptDelta;
      const exhausted = newAttempts >= job.maxAttempts;
      const nextStatus: TelegramOutboxStatus = exhausted ? "FAILED" : "PENDING";
      const safeError = sanitizeErrorMessage(error, config.botToken);
      const nextRetryAt = new Date(
        now.getTime() + computeOutboxBackoffMs(newAttempts),
      );

      await db.$transaction(async (tx) => {
        await tx.telegramOutbox.update({
          where: { id: job.id },
          data: {
            status: nextStatus,
            attempts: newAttempts,
            lockedAt: null,
            nextAttemptAt: nextRetryAt,
            lastError: safeError,
          },
        });

        if (job.verificationMessageId) {
          const existingMsg = await tx.verificationMessage.findUnique({
            where: { id: job.verificationMessageId },
            select: { metadata: true },
          });
          const nextMeta =
            existingMsg?.metadata &&
            typeof existingMsg.metadata === "object" &&
            !Array.isArray(existingMsg.metadata)
              ? { ...(existingMsg.metadata as Record<string, unknown>) }
              : {};
          nextMeta.deliveryError = safeError;
          nextMeta.telegramDeliveryAttempts = newAttempts;
          nextMeta.outboxStatus = nextStatus;

          await tx.verificationMessage.update({
            where: { id: job.verificationMessageId },
            data: {
              deliveryStatus: "FAILED",
              externalChatId: job.chatId,
              metadata: nextMeta as Prisma.InputJsonValue,
            },
          });
        }

        const vr = await tx.verificationRequest.findUnique({
          where: { id: job.verificationRequestId },
          select: { id: true, reference: true, requestId: true },
        });

        if (vr && job.kind === "VERIFICATION_REQUEST") {
          await tx.verificationRequest.update({
            where: { id: vr.id },
            data: {
              notificationStatus: "FAILED",
              notificationAttempts: { increment: attemptDelta },
              notificationChatId: job.chatId,
              notificationError:
                "Telegram notification failed; the verification request remains open in the SpareAid in-app queue.",
            },
          });
        }

        if (vr) {
          await tx.auditLog.create({
            data: {
              action:
                job.kind === "VERIFICATION_REQUEST"
                  ? "verification.notification.failed"
                  : "verification.message.failed",
              entityType: "VerificationRequest",
              entityId: vr.id,
              actorId: null,
              summary: `Telegram delivery failed for ${vr.reference}; original record preserved in SpareAid.`,
              metadata: {
                outboxId: job.id,
                kind: job.kind,
                verificationRequestId: vr.id,
                reference: vr.reference,
                requestId: vr.requestId,
                holderId: job.holderId,
                attempts: newAttempts,
                nextStatus,
                error: safeError,
              },
            },
          });
        }
      }, OUTBOX_TX_OPTIONS);

      if (exhausted) summary.failed += 1;
      else summary.retrying += 1;
    }
  }

  return summary;
}
