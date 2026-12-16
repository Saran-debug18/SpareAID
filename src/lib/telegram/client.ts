import type { TelegramConfig } from "./config.ts";

/**
 * Minimal Telegram Bot API client.
 *
 * The token appears only in the request URL to Telegram. Error messages and
 * logs use the method name and HTTP status, never the token.
 */

export class TelegramApiError extends Error {
  method: string;
  status: number | null;

  constructor(method: string, message: string, status: number | null = null) {
    super(message);
    this.name = "TelegramApiError";
    this.method = method;
    this.status = status;
  }
}

export class TelegramDeliveryError extends Error {
  attempts: number;

  constructor(attempts: number) {
    super(`Telegram delivery failed after ${attempts} attempt${attempts === 1 ? "" : "s"}.`);
    this.name = "TelegramDeliveryError";
    this.attempts = attempts;
  }
}

export type TelegramInlineButton = {
  text: string;
  callback_data?: string;
};

export type TelegramInlineKeyboard = TelegramInlineButton[][];

export type SendTelegramMessageInput = {
  chatId: string;
  text: string;
  replyMarkup?: { inline_keyboard: TelegramInlineKeyboard };
};

export type SendTelegramMessageResult = {
  messageId: string;
  attempts: number;
};

function safeDescription(value: unknown, token: string): string {
  const raw = typeof value === "string" ? value : "";
  const cleaned = raw.replaceAll(token, "[redacted]").slice(0, 240);
  return cleaned || "Telegram returned an error.";
}

async function callTelegramApi<T>(
  config: TelegramConfig,
  method: string,
  payload: Record<string, unknown>,
): Promise<T> {
  const url = `${config.apiBaseUrl}/bot${config.botToken}/${method}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    const timedOut = error instanceof Error && error.name === "AbortError";
    throw new TelegramApiError(
      method,
      timedOut
        ? `Telegram request timed out after ${config.timeoutMs} ms.`
        : `Telegram request failed before a response.`,
      null,
    );
  }
  clearTimeout(timer);

  const body = (await response.json().catch(() => null)) as
    | { ok?: boolean; result?: unknown; description?: string }
    | null;

  if (!response.ok || !body || body.ok !== true) {
    throw new TelegramApiError(
      method,
      `Telegram ${method} returned HTTP ${response.status}: ${safeDescription(
        body?.description,
        config.botToken,
      )}`,
      response.status,
    );
  }

  return body.result as T;
}

/** Send one message. No retry. */
export async function sendTelegramMessage(
  config: TelegramConfig,
  input: SendTelegramMessageInput,
): Promise<string> {
  const result = await callTelegramApi<{ message_id?: number }>(config, "sendMessage", {
    chat_id: input.chatId,
    text: input.text,
    ...(input.replyMarkup ? { reply_markup: input.replyMarkup } : {}),
  });
  if (typeof result?.message_id !== "number") {
    throw new TelegramApiError("sendMessage", "Telegram returned no message id.", 200);
  }
  return String(result.message_id);
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Send a message with bounded retries. A failed attempt is retried after
 * `retryDelayMs`. The final error reports the attempt count and never the token.
 */
export async function sendTelegramMessageWithRetry(
  config: TelegramConfig,
  input: SendTelegramMessageInput,
  options: { maxAttempts?: number } = {},
): Promise<SendTelegramMessageResult> {
  const maxAttempts = options.maxAttempts ?? config.maxSendAttempts;
  let attempts = 0;
  let lastError: unknown = null;

  while (attempts < maxAttempts) {
    attempts += 1;
    try {
      const messageId = await sendTelegramMessage(config, input);
      return { messageId, attempts };
    } catch (error) {
      lastError = error;
      if (attempts < maxAttempts) {
        const waitMs =
          error instanceof TelegramApiError && error.status === 429
            ? Math.max(config.retryDelayMs, 250)
            : config.retryDelayMs;
        await sleep(waitMs);
      }
    }
  }

  void lastError;
  throw new TelegramDeliveryError(attempts);
}

/** Best-effort answer to a callback query. Errors are ignored by the caller. */
export async function answerTelegramCallback(
  config: TelegramConfig,
  callbackQueryId: string,
  text?: string,
): Promise<void> {
  await callTelegramApi(config, "answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    ...(text ? { text: text.slice(0, 200) } : {}),
  });
}
