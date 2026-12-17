import {
  getGroqConfig,
  GroqConfigError,
  type GroqConfig,
} from "./config.ts";
import {
  extractionFields,
  groqExtractionResponseSchema,
  type GroqExtractedRow,
} from "./schema.ts";

/**
 * Groq hosted inference client for inventory row extraction.
 *
 * Uses the OpenAI-compatible chat completions endpoint with JSON object output.
 * Every response is parsed and checked against the strict Zod schema. A bad
 * response, a timeout, a rate limit or a missing key is an error. This module
 * never invents a fallback extraction.
 */

export class GroqError extends Error {
  code: string;
  status?: number;
  retryAfter?: string | null;

  constructor(message: string, code: string, status?: number) {
    super(message);
    this.name = "GroqError";
    this.code = code;
    this.status = status;
  }
}

export class GroqTimeoutError extends GroqError {
  constructor(message = "AI extraction timed out before Groq answered.") {
    super(message, "GROQ_TIMEOUT");
    this.name = "GroqTimeoutError";
  }
}

export class GroqRateLimitError extends GroqError {
  constructor(retryAfter?: string | null) {
    super(
      "AI extraction was rate limited by Groq. Wait and try again.",
      "GROQ_RATE_LIMIT",
      429,
    );
    this.name = "GroqRateLimitError";
    this.retryAfter = retryAfter ?? null;
  }
}

export class GroqApiError extends GroqError {
  constructor(status: number) {
    super(`Groq returned HTTP ${status}. Try again later.`, "GROQ_API_ERROR", status);
    this.name = "GroqApiError";
  }
}

export class GroqMalformedResponseError extends GroqError {
  constructor(message = "Groq returned a response that did not match the required extraction format.") {
    super(message, "GROQ_MALFORMED_RESPONSE");
    this.name = "GroqMalformedResponseError";
  }
}

export type GroqInputRow = {
  rowId: string;
  rowNumber: number;
  rawText: string;
  rawData: unknown;
};

export type ExtractOptions = {
  config?: GroqConfig;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
};

const SYSTEM_PROMPT = `You extract spare-part inventory rows from messy factory spreadsheets.

Return JSON only, with the exact top-level shape {"rows":[...]}. Return exactly one object per input row, with the same rowId.

Each row object must have exactly these keys:
{
  "rowId": string,
  "partDescription": string | null,
  "manufacturer": string | null,
  "designation": string | null,
  "manufacturerPartNumber": string | null,
  "category": string | null,
  "quantity": integer >= 0 | null,
  "unit": string | null,
  "condition": "NEW" | "USED" | "REFURBISHED" | null,
  "boreMm": integer millimetres | null,
  "outerDiameterMm": integer millimetres | null,
  "widthMm": integer millimetres | null,
  "binLocation": string | null,
  "additionalSpecifications": string | null,
  "fieldBasis": { every field above except rowId must appear here, each mapped to "stated" | "inferred" | "unknown" },
  "confidence": number from 0 to 1,
  "fieldConfidence": optional object of field names to numbers 0..1,
  "warnings": array of short strings
}

Rules:
1. Use only information in the supplied row. Do not invent manufacturers, designations, part numbers, dimensions, quantities, conditions or cross-references.
2. Unknown values MUST be null. Never guess a value to fill an empty field.
3. Preserve the original description in partDescription. Do not translate, shorten or rewrite it.
4. Distinguish explicitly stated values from inferred values:
   - "stated" only when the row explicitly gives the value.
   - "inferred" only when the value is strongly implied by the text.
   - "unknown" when the value is null.
   A null value must have fieldBasis "unknown". A non-null value must be "stated" or "inferred".
5. Do NOT derive outer diameter or width from a bearing designation. If the row only has a designation such as 6205-2RS and no explicit OD or width, set outerDiameterMm and widthMm to null. A bore may only be set when the row explicitly states the bore or inside diameter.
6. Do NOT assume manufacturer cross-references or equivalent parts. Report only the manufacturer written in the row.
7. Do NOT decide engineering compatibility, interchangeability, matching tiers or rankings. That is not part of this task.
8. condition: use "NEW", "USED" or "REFURBISHED" only when the row states it; otherwise null.
9. quantity: convert a stated quantity such as "5 pcs" or "12x" to a whole number. If no quantity is stated, use null. unit: keep a stated unit as text, otherwise null.
10. manufacturerPartNumber: use only when a part number is separately stated as a manufacturer/OEM number. Otherwise null.
11. dimensions: whole millimetres only, from explicitly stated bore/ID, OD/outer diameter, width/thickness values. Otherwise null.
12. Report uncertainty in confidence, fieldConfidence and warnings.

Fields: ${extractionFields.join(", ")}.`;

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function buildUserPrompt(rows: GroqInputRow[]): string {
  const payload = rows.map((row) => ({
    rowId: row.rowId,
    rowNumber: row.rowNumber,
    rawText: clip(row.rawText, 4000),
    rawData: row.rawData,
  }));
  return `Extract these spreadsheet rows:\n${JSON.stringify(payload)}`;
}

function orderAndCheckRows(
  output: GroqExtractedRow[],
  inputs: GroqInputRow[],
): GroqExtractedRow[] {
  if (output.length !== inputs.length) {
    throw new GroqMalformedResponseError(
      "Groq returned a different number of rows than were sent.",
    );
  }

  const byId = new Map<string, GroqExtractedRow>();
  for (const row of output) {
    if (byId.has(row.rowId)) {
      throw new GroqMalformedResponseError("Groq returned a duplicate rowId.");
    }
    byId.set(row.rowId, row);
  }

  const ordered: GroqExtractedRow[] = [];
  for (const input of inputs) {
    const row = byId.get(input.rowId);
    if (!row) {
      throw new GroqMalformedResponseError(
        "Groq did not return an extraction for every input row.",
      );
    }
    ordered.push(row);
  }
  return ordered;
}

function parseContent(content: string, inputs: GroqInputRow[]): GroqExtractedRow[] {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    throw new GroqMalformedResponseError(
      "Groq returned malformed JSON, so no extraction was accepted.",
    );
  }

  const parsed = groqExtractionResponseSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first?.path?.length ? ` (${first.path.join(".")})` : "";
    throw new GroqMalformedResponseError(
      `Groq returned data that failed validation${where}. No extraction was accepted.`,
    );
  }

  return orderAndCheckRows(parsed.data.rows, inputs);
}

/**
 * Extract structured inventory fields for a small batch of rows.
 *
 * @throws GroqConfigError when GROQ_API_KEY or GROQ_MODEL is missing.
 * @throws GroqTimeoutError on timeout.
 * @throws GroqRateLimitError on HTTP 429.
 * @throws GroqApiError on another HTTP failure.
 * @throws GroqMalformedResponseError on malformed or schema-invalid output.
 */
export async function extractRowsWithGroq(
  inputs: GroqInputRow[],
  options: ExtractOptions = {},
): Promise<GroqExtractedRow[]> {
  if (inputs.length === 0) return [];
  if (inputs.length > 50) {
    throw new Error("Groq chunks cannot contain more than 50 rows.");
  }

  const config = options.config ?? getGroqConfig();
  const fetchImpl = options.fetchImpl ?? fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  let abortListener: (() => void) | null = null;
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    abortListener = () => controller.abort();
    options.signal.addEventListener("abort", abortListener, { once: true });
  }

  let response: Response;
  try {
    response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: buildUserPrompt(inputs) },
        ],
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (
      controller.signal.aborted ||
      (error instanceof Error &&
        (error.name === "AbortError" || error.name === "TimeoutError"))
    ) {
      throw new GroqTimeoutError();
    }
    throw new GroqApiError(0);
  } finally {
    clearTimeout(timer);
    if (options.signal && abortListener) {
      options.signal.removeEventListener("abort", abortListener);
    }
  }

  if (response.status === 429) {
    throw new GroqRateLimitError(response.headers.get("retry-after"));
  }
  if (!response.ok) {
    throw new GroqApiError(response.status);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new GroqMalformedResponseError("Groq returned a response that was not JSON.");
  }

  const content = (body as { choices?: { message?: { content?: unknown } }[] })
    ?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim().length === 0) {
    throw new GroqMalformedResponseError(
      "Groq returned no message content for the extraction.",
    );
  }

  return parseContent(content, inputs);
}

function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableGroqError(error: unknown): boolean {
  if (error instanceof GroqRateLimitError) return true;
  if (error instanceof GroqTimeoutError) return true;
  if (error instanceof GroqApiError) {
    const status = error.status ?? 0;
    return status === 0 || status === 408 || status >= 500;
  }
  return false;
}

/**
 * Bounded retry wrapper around `extractRowsWithGroq` for HTTP 429 and transient
 * 5xx/network failures. Respects AbortSignal and caps backoff inside a single
 * serverless request budget.
 */
export async function extractRowsWithGroqWithRetry(
  inputs: GroqInputRow[],
  options: ExtractOptions & { maxAttempts?: number } = {},
): Promise<GroqExtractedRow[]> {
  const configured = Number(process.env.GROQ_MAX_ATTEMPTS ?? 3);
  const defaultMax =
    Number.isFinite(configured) && configured >= 1 ? Math.min(5, Math.floor(configured)) : 3;
  const maxAttempts = Math.max(1, Math.min(5, options.maxAttempts ?? defaultMax));

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await extractRowsWithGroq(inputs, options);
    } catch (error) {
      lastError = error;
      if (
        attempt >= maxAttempts ||
        !isRetryableGroqError(error) ||
        options.signal?.aborted
      ) {
        throw error;
      }

      let delayMs = Math.min(2_000, 250 * 2 ** (attempt - 1));
      if (error instanceof GroqRateLimitError && error.retryAfter) {
        const parsedSec = Number(error.retryAfter);
        if (Number.isFinite(parsedSec) && parsedSec > 0) {
          delayMs = Math.min(2_000, Math.round(parsedSec * 1000));
        }
      }
      await sleepMs(delayMs);
    }
  }
  throw lastError;
}

export function safeGroqErrorMessage(error: unknown): string {
  if (error instanceof GroqConfigError) return error.message;
  if (error instanceof GroqRateLimitError) return error.message;
  if (error instanceof GroqTimeoutError) return error.message;
  if (error instanceof GroqMalformedResponseError) return error.message;
  if (error instanceof GroqApiError) return error.message;
  return "AI extraction failed. No extracted data was fabricated.";
}

export { GroqConfigError, getGroqConfig };
export type { GroqConfig };
