/**
 * Server-only Groq configuration.
 *
 * The API key is read from GROQ_API_KEY and never logged, returned or sent to
 * the browser. The model is read from GROQ_MODEL so it can be changed without
 * editing code. GROQ_API_BASE_URL is optional and exists so automated tests can
 * point the client at a local mock; the default is the official Groq API.
 */

export const GROQ_DEFAULT_BASE_URL = "https://api.groq.com/openai/v1";
export const GROQ_DEFAULT_TIMEOUT_MS = 30_000;

export class GroqConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GroqConfigError";
  }
}

export type GroqConfig = {
  apiKey: string;
  model: string;
  baseUrl: string;
  timeoutMs: number;
};

function parseTimeout(value: string | undefined): number {
  if (!value || !value.trim()) return GROQ_DEFAULT_TIMEOUT_MS;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 500 || parsed > 120_000) {
    return GROQ_DEFAULT_TIMEOUT_MS;
  }
  return Math.floor(parsed);
}

export function getGroqConfig(
  env: Record<string, string | undefined> = process.env,
): GroqConfig {
  const apiKey = (env.GROQ_API_KEY ?? "").trim();
  if (!apiKey) {
    throw new GroqConfigError(
      "AI extraction is not configured. Set GROQ_API_KEY on the server and restart.",
    );
  }

  const model = (env.GROQ_MODEL ?? "").trim();
  if (!model) {
    throw new GroqConfigError(
      "AI extraction is not configured. Set GROQ_MODEL on the server and restart.",
    );
  }

  const rawBaseUrl = (env.GROQ_API_BASE_URL ?? GROQ_DEFAULT_BASE_URL).trim();
  const baseUrl = rawBaseUrl.replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s]+$/i.test(baseUrl)) {
    throw new GroqConfigError(
      "GROQ_API_BASE_URL must be an http or https URL.",
    );
  }

  return {
    apiKey,
    model,
    baseUrl,
    timeoutMs: parseTimeout(env.GROQ_TIMEOUT_MS),
  };
}
