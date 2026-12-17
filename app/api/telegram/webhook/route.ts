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
  deliverTelegramWebhookUpdate,
  parseTelegramUpdate,
} from "~/lib/telegram/webhook";

/**
 * POST /api/telegram/webhook
 *
 * Telegram Bot API webhook. Requests must carry the secret token in
 * `X-Telegram-Bot-Api-Secret-Token`. Updates follow a crash-safe lifecycle
 * (`RECEIVED -> PROCESSING -> PROCESSED | FAILED`) with row-level locking and
 * atomic completion so retries after crashes or failures succeed without
 * duplicating completed side effects, and failed deliveries return non-2xx.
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

    const json = await readJsonBody(request, { maxBytes: MAX_WEBHOOK_BYTES, checkOrigin: false });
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
    const delivery = await deliverTelegramWebhookUpdate(db, parsed, config);

    if (delivery.kind === "rate_limited") {
      return apiSuccess({
        ok: true,
        rateLimited: true,
        processed: false,
        status: "IGNORED",
      });
    }
    if (delivery.kind === "duplicate") {
      return apiSuccess({
        ok: true,
        duplicate: true,
        processed: false,
        status: delivery.status,
      });
    }
    if (delivery.kind === "in_progress") {
      return apiFailure(
        409,
        "CONFLICT",
        "Telegram update is currently being processed. Retry if delivery did not complete.",
      );
    }
    if (delivery.kind === "failed") {
      return apiFailure(
        503,
        "SERVICE_UNAVAILABLE",
        "Telegram update processing failed; update marked FAILED for retry.",
      );
    }

    return apiSuccess({
      ok: true,
      duplicate: false,
      processed: true,
      status: "PROCESSED",
      attempts: delivery.attempts,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
