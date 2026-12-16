import { timingSafeEqual } from "node:crypto";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import {
  getTelegramConfig,
  getTelegramWebhookSecret,
  TelegramConfigError,
} from "~/lib/telegram/config";
import {
  parseTelegramUpdate,
  processTelegramUpdate,
} from "~/lib/telegram/webhook";

/**
 * POST /api/telegram/webhook
 *
 * Telegram Bot API webhook. Requests must carry the secret token in
 * `X-Telegram-Bot-Api-Secret-Token`. The update id is stored before processing
 * so a repeated delivery has no second effect. Callback data is validated
 * against the linked holder, the verification request and its state.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_WEBHOOK_BYTES = 64 * 1024;

function secretsEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

function isUniqueError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

export async function POST(request: Request) {
  try {
    let expectedSecret: string;
    try {
      expectedSecret = getTelegramWebhookSecret();
    } catch (error) {
      if (error instanceof TelegramConfigError) {
        return apiFailure(503, "SERVICE_UNAVAILABLE", error.message);
      }
      throw error;
    }

    const provided = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
    if (!secretsEqual(provided, expectedSecret)) {
      return apiFailure(401, "UNAUTHORIZED", "Invalid Telegram webhook secret.");
    }

    let config;
    try {
      config = getTelegramConfig();
    } catch (error) {
      if (error instanceof TelegramConfigError) {
        return apiFailure(503, "SERVICE_UNAVAILABLE", error.message);
      }
      throw error;
    }

    const json = await readJsonBody(request, { maxBytes: MAX_WEBHOOK_BYTES });
    if (!json.ok) return json.response;

    const parsed = parseTelegramUpdate(json.body);
    if (!parsed) {
      return apiFailure(
        422,
        "VALIDATION_ERROR",
        "The request body is not a valid Telegram update.",
      );
    }

    const db = getDb();
    let recordId: string;
    try {
      const record = await db.telegramUpdate.create({
        data: {
          updateId: BigInt(parsed.updateId),
          kind: parsed.kind,
          chatId: parsed.kind === "other" ? parsed.chatId : parsed.chatId || null,
          telegramUserId:
            parsed.kind === "other" ? parsed.personId : parsed.person.id,
          status: "RECEIVED",
        },
        select: { id: true },
      });
      recordId = record.id;
    } catch (error) {
      if (isUniqueError(error)) {
        return apiSuccess({ ok: true, duplicate: true, processed: false });
      }
      throw error;
    }

    const now = new Date();
    if (parsed.chatId) {
      const since = new Date(now.getTime() - 60 * 1000);
      const recent = await db.telegramUpdate.count({
        where: { chatId: parsed.chatId, receivedAt: { gte: since } },
      });
      if (recent > config.maxUpdatesPerMinute) {
        await db.telegramUpdate.update({
          where: { id: recordId },
          data: {
            status: "IGNORED",
            errorMessage: "Rate limit exceeded.",
            processedAt: now,
          },
        });
        return apiSuccess({ ok: true, rateLimited: true, processed: false });
      }
    }

    try {
      await processTelegramUpdate(db, parsed, config);
      await db.telegramUpdate.update({
        where: { id: recordId },
        data: { status: "PROCESSED", processedAt: new Date() },
      });
      return apiSuccess({ ok: true, duplicate: false, processed: true });
    } catch (error) {
      const safeName = error instanceof Error ? error.name : "UnknownError";
      await db.telegramUpdate.update({
        where: { id: recordId },
        data: {
          status: "FAILED",
          errorMessage: safeName.slice(0, 80),
          processedAt: new Date(),
        },
      });
      console.error(`[telegram] webhook processing failed: ${safeName}`);
      return apiSuccess({ ok: true, duplicate: false, processed: false });
    }
  } catch (error) {
    return handleRouteError(error);
  }
}
