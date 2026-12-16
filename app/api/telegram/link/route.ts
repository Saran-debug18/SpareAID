import { requireSession } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import {
  getTelegramLinkConfig,
  TelegramConfigError,
} from "~/lib/telegram/config";
import {
  createTelegramLinkToken,
  TelegramLinkRateLimitError,
} from "~/lib/telegram/linking";
import {
  getHolderTelegramConnection,
  listHolderVerifications,
} from "~/lib/verification/queries";

/**
 * /api/telegram/link
 *
 * GET  holder's Telegram connection state and current verification requests
 * POST create a single-use Telegram account-linking code for the session holder
 *
 * Only an authenticated HOLDER with a linked holder can call these routes.
 * The holder is always taken from the session. Any holderId or userId in a
 * request body is ignored. The raw link code appears only in this response; the
 * database stores its hash. The bot token is never returned.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireLinkedHolder() {
  const auth = await requireSession();
  if (!auth.ok) return { ok: false as const, response: auth.response };
  const user = auth.user;

  if (user.role !== "HOLDER") {
    return {
      ok: false as const,
      response: apiFailure(
        403,
        "FORBIDDEN",
        "Only a holder account can connect Telegram.",
      ),
    };
  }
  if (!user.holderId || !user.holder) {
    return {
      ok: false as const,
      response: apiFailure(
        403,
        "FORBIDDEN",
        "This holder account has no holder linked. Ask an administrator to link it.",
      ),
    };
  }
  return { ok: true as const, user, holder: user.holder };
}

export async function GET() {
  try {
    const guard = await requireLinkedHolder();
    if (!guard.ok) return guard.response;

    let config;
    try {
      config = getTelegramLinkConfig();
    } catch (error) {
      if (error instanceof TelegramConfigError) {
        return apiFailure(503, "SERVICE_UNAVAILABLE", error.message);
      }
      throw error;
    }

    const db = getDb();
    const [connection, verificationRequests] = await Promise.all([
      getHolderTelegramConnection(db, guard.holder.id),
      listHolderVerifications(db, guard.holder.id),
    ]);

    return apiSuccess({
      connected: connection.connected,
      botUsername: config.botUsername,
      telegram: connection.connected
        ? {
            username: connection.telegramUsername,
            displayName: connection.telegramDisplayName,
            linkedAt: connection.linkedAt,
          }
        : null,
      linkTtlMinutes: config.linkTtlMinutes,
      verificationTtlMinutes: config.verificationTtlMinutes,
      verificationRequests,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST() {
  try {
    const guard = await requireLinkedHolder();
    if (!guard.ok) return guard.response;

    if (!guard.holder.active) {
      return apiFailure(
        409,
        "CONFLICT",
        "This holder is inactive. Ask an administrator to reactivate it before connecting Telegram.",
      );
    }

    let config;
    try {
      config = getTelegramLinkConfig();
    } catch (error) {
      if (error instanceof TelegramConfigError) {
        return apiFailure(503, "SERVICE_UNAVAILABLE", error.message);
      }
      throw error;
    }

    const db = getDb();
    const link = await createTelegramLinkToken(db, {
      holderId: guard.holder.id,
      userId: guard.user.id,
      config,
    });

    return apiSuccess(
      {
        token: link.token,
        deepLink: link.deepLink,
        botUsername: link.botUsername,
        manualCommand: `/start ${link.token}`,
        expiresAt: link.expiresAt.toISOString(),
        linkTtlMinutes: config.linkTtlMinutes,
        connected: false,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof TelegramLinkRateLimitError) {
      return apiFailure(429, "RATE_LIMITED", error.message);
    }
    if (error instanceof TelegramConfigError) {
      return apiFailure(503, "SERVICE_UNAVAILABLE", error.message);
    }
    return handleRouteError(error);
  }
}
