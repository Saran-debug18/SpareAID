/**
 * Server-only Telegram configuration.
 *
 * The bot token and webhook secret are read from the environment on each call.
 * They are never logged, returned to a client or given a NEXT_PUBLIC_ prefix.
 */

export const TELEGRAM_DEFAULT_API_BASE_URL = "https://api.telegram.org";
export const TELEGRAM_DEFAULT_TIMEOUT_MS = 10_000;
export const TELEGRAM_DEFAULT_MAX_SEND_ATTEMPTS = 3;
export const TELEGRAM_DEFAULT_RETRY_DELAY_MS = 400;
export const TELEGRAM_DEFAULT_LINK_TTL_MINUTES = 10;
export const TELEGRAM_DEFAULT_VERIFICATION_TTL_MINUTES = 120;
export const TELEGRAM_DEFAULT_MAX_UPDATES_PER_MINUTE = 40;
export const TELEGRAM_DEFAULT_LINK_TOKENS_PER_10_MINUTES = 10;

export class TelegramConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TelegramConfigError";
  }
}

type Env = Record<string, string | undefined>;

function intValue(
  env: Env,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new TelegramConfigError(
      `${name} must be a whole number from ${min} to ${max}.`,
    );
  }
  return parsed;
}

function cleanUsername(value: string | undefined): string | null {
  if (!value) return null;
  const clean = value.trim().replace(/^@/, "");
  if (clean.length === 0) return null;
  if (!/^[A-Za-z0-9_]{5,64}$/.test(clean)) {
    throw new TelegramConfigError(
      "TELEGRAM_BOT_USERNAME must be a Telegram bot username.",
    );
  }
  return clean;
}

export type TelegramLinkConfig = {
  botUsername: string | null;
  linkTtlMinutes: number;
  linkTokensPerTenMinutes: number;
  verificationTtlMinutes: number;
};

/** Config needed to create a link code. The bot token is not needed here. */
export function getTelegramLinkConfig(env: Env = process.env): TelegramLinkConfig {
  return {
    botUsername: cleanUsername(env.TELEGRAM_BOT_USERNAME),
    linkTtlMinutes: intValue(
      env,
      "TELEGRAM_LINK_TTL_MINUTES",
      TELEGRAM_DEFAULT_LINK_TTL_MINUTES,
      1,
      60,
    ),
    linkTokensPerTenMinutes: intValue(
      env,
      "TELEGRAM_LINK_TOKENS_PER_10_MINUTES",
      TELEGRAM_DEFAULT_LINK_TOKENS_PER_10_MINUTES,
      1,
      100,
    ),
    verificationTtlMinutes: intValue(
      env,
      "TELEGRAM_VERIFICATION_TTL_MINUTES",
      TELEGRAM_DEFAULT_VERIFICATION_TTL_MINUTES,
      5,
      1440,
    ),
  };
}

export type TelegramConfig = {
  botToken: string;
  botUsername: string | null;
  apiBaseUrl: string;
  timeoutMs: number;
  maxSendAttempts: number;
  retryDelayMs: number;
  linkTtlMinutes: number;
  verificationTtlMinutes: number;
  maxUpdatesPerMinute: number;
  linkTokensPerTenMinutes: number;
};

/** Config needed to call the Telegram Bot API and process webhook updates. */
export function getTelegramConfig(env: Env = process.env): TelegramConfig {
  const botToken = (env.TELEGRAM_BOT_TOKEN ?? "").trim();
  if (botToken.length === 0) {
    throw new TelegramConfigError(
      "Telegram is not configured. Set TELEGRAM_BOT_TOKEN on the server.",
    );
  }
  if (/\s/.test(botToken)) {
    throw new TelegramConfigError("TELEGRAM_BOT_TOKEN contains whitespace.");
  }

  const link = getTelegramLinkConfig(env);
  const apiBaseUrl = (
    env.TELEGRAM_API_BASE_URL?.trim() || TELEGRAM_DEFAULT_API_BASE_URL
  ).replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(apiBaseUrl)) {
    throw new TelegramConfigError(
      "TELEGRAM_API_BASE_URL must be an http or https URL.",
    );
  }

  return {
    ...link,
    botToken,
    apiBaseUrl,
    timeoutMs: intValue(
      env,
      "TELEGRAM_TIMEOUT_MS",
      TELEGRAM_DEFAULT_TIMEOUT_MS,
      500,
      60_000,
    ),
    maxSendAttempts: intValue(
      env,
      "TELEGRAM_MAX_SEND_ATTEMPTS",
      TELEGRAM_DEFAULT_MAX_SEND_ATTEMPTS,
      1,
      5,
    ),
    retryDelayMs: intValue(
      env,
      "TELEGRAM_RETRY_DELAY_MS",
      TELEGRAM_DEFAULT_RETRY_DELAY_MS,
      0,
      5_000,
    ),
    maxUpdatesPerMinute: intValue(
      env,
      "TELEGRAM_MAX_UPDATES_PER_MINUTE",
      TELEGRAM_DEFAULT_MAX_UPDATES_PER_MINUTE,
      1,
      1_000,
    ),
  };
}

/** Webhook secret token, configured with Telegram setWebhook secret_token. */
export function getTelegramWebhookSecret(env: Env = process.env): string {
  const secret = (env.TELEGRAM_WEBHOOK_SECRET ?? "").trim();
  if (secret.length < 16) {
    throw new TelegramConfigError(
      "Telegram webhook is not configured. Set TELEGRAM_WEBHOOK_SECRET (16 or more characters).",
    );
  }
  if (!/^[A-Za-z0-9_-]+$/.test(secret)) {
    throw new TelegramConfigError(
      "TELEGRAM_WEBHOOK_SECRET can contain only letters, digits, underscores and dashes.",
    );
  }
  return secret;
}
