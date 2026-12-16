import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractRowsWithGroq,
  GroqApiError,
  GroqMalformedResponseError,
  GroqRateLimitError,
  GroqTimeoutError,
} from "../../src/lib/groq/client.ts";
import {
  getGroqConfig,
  GroqConfigError,
  type GroqConfig,
} from "../../src/lib/groq/config.ts";
import { extractionFields } from "../../src/lib/groq/schema.ts";

const CONFIG: GroqConfig = {
  apiKey: "test-secret-key-not-real",
  model: "test-model",
  baseUrl: "https://mock.groq.invalid/openai/v1",
  timeoutMs: 1000,
};

const INPUT = [
  {
    rowId: "row-1",
    rowNumber: 2,
    rawText: "SKF 6205-2RS NEW qty 5 pcs 25x52x15",
    rawData: { columns: { Description: "SKF 6205-2RS NEW qty 5 pcs 25x52x15" } },
  },
];

const EMPTY_VALUES: Record<string, null> = Object.fromEntries(
  extractionFields.map((field) => [field, null]),
);

function makeAiRow(input: Record<string, unknown> = {}): Record<string, unknown> {
  const values: Record<string, unknown> = { ...EMPTY_VALUES };
  const basis: Record<string, string> = {};
  for (const field of extractionFields) {
    if (Object.prototype.hasOwnProperty.call(input, field)) {
      values[field] = input[field];
    }
    basis[field] = values[field] === null ? "unknown" : "stated";
  }
  if (input.basis && typeof input.basis === "object") {
    Object.assign(basis, input.basis as Record<string, string>);
  }
  return {
    rowId: (input.rowId as string | undefined) ?? "row-1",
    ...values,
    fieldBasis: basis,
    ...(input.fieldConfidence ? { fieldConfidence: input.fieldConfidence } : {}),
    confidence: typeof input.confidence === "number" ? input.confidence : 0.9,
    warnings: Array.isArray(input.warnings) ? input.warnings : [],
  };
}

function chatResponse(content: string, status = 200): Response {
  return new Response(
    JSON.stringify({
      id: "chatcmpl-test",
      choices: [{ index: 0, message: { role: "assistant", content } }],
    }),
    { status, headers: { "content-type": "application/json" } },
  );
}

describe("Groq configuration", () => {
  it("returns a clear configuration error when GROQ_API_KEY is missing", () => {
    assert.throws(
      () => getGroqConfig({ GROQ_MODEL: "test-model" }),
      (error: unknown) =>
        error instanceof GroqConfigError &&
        /GROQ_API_KEY/.test(error.message) &&
        !/test-model/.test(error.message),
    );
    assert.throws(
      () => getGroqConfig({ GROQ_API_KEY: "secret-value" }),
      (error: unknown) =>
        error instanceof GroqConfigError && /GROQ_MODEL/.test(error.message),
    );
  });

  it("reads the key and model from the environment and defaults to the official base URL", () => {
    const config = getGroqConfig({
      GROQ_API_KEY: "secret-value",
      GROQ_MODEL: "custom-model",
    });
    assert.equal(config.apiKey, "secret-value");
    assert.equal(config.model, "custom-model");
    assert.equal(config.baseUrl, "https://api.groq.com/openai/v1");
    assert.equal(config.timeoutMs, 30_000);
  });
});

describe("Groq extraction client", () => {
  it("accepts a valid structured response and leaves unknown fields null", async () => {
    const seen: { body?: Record<string, unknown>; auth?: string | null } = {};
    const row = makeAiRow({
      partDescription: "SKF 6205-2RS NEW qty 5 pcs 25x52x15",
      manufacturer: "SKF",
      designation: "6205-2RS",
      quantity: 5,
      unit: "pcs",
      condition: "NEW",
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
      confidence: 0.93,
      fieldConfidence: { designation: 0.95, boreMm: 0.9 },
      warnings: [],
    });
    assert.equal(row.manufacturerPartNumber, null);
    assert.equal(row.category, null);
    assert.equal(row.additionalSpecifications, null);

    const result = await extractRowsWithGroq(INPUT, {
      config: CONFIG,
      fetchImpl: async (url, init) => {
        assert.equal(String(url), "https://mock.groq.invalid/openai/v1/chat/completions");
        seen.auth = new Headers(init?.headers).get("authorization");
        seen.body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return chatResponse(JSON.stringify({ rows: [row] }));
      },
    });

    assert.equal(seen.auth, "Bearer test-secret-key-not-real");
    assert.equal(seen.body?.model, "test-model");
    assert.deepEqual(seen.body?.response_format, { type: "json_object" });
    assert.equal(result.length, 1);
    assert.equal(result[0].designation, "6205-2RS");
    assert.equal(result[0].manufacturer, "SKF");
    assert.equal(result[0].manufacturerPartNumber, null);
    assert.equal(result[0].category, null);
    assert.equal(result[0].additionalSpecifications, null);
    assert.equal(result[0].fieldBasis.boreMm, "stated");
    assert.equal(result[0].fieldBasis.widthMm, "stated");
    assert.equal(result[0].fieldBasis.manufacturerPartNumber, "unknown");
  });

  it("rejects malformed JSON from Groq instead of inventing data", async () => {
    await assert.rejects(
      extractRowsWithGroq(INPUT, {
        config: CONFIG,
        fetchImpl: async () => chatResponse("this is not json"),
      }),
      (error: unknown) =>
        error instanceof GroqMalformedResponseError &&
        error.code === "GROQ_MALFORMED_RESPONSE" &&
        !error.message.includes(CONFIG.apiKey),
    );
  });

  it("rejects schema-invalid output such as a non-null field marked unknown", async () => {
    const bad = makeAiRow({
      designation: "6205-2RS",
      basis: { designation: "unknown" },
    });
    await assert.rejects(
      extractRowsWithGroq(INPUT, {
        config: CONFIG,
        fetchImpl: async () => chatResponse(JSON.stringify({ rows: [bad] })),
      }),
      (error: unknown) => error instanceof GroqMalformedResponseError,
    );
  });

  it("rejects missing, extra or mismatched rowIds", async () => {
    const wrongId = makeAiRow({ rowId: "row-999", designation: "6205-2RS" });
    await assert.rejects(
      extractRowsWithGroq(INPUT, {
        config: CONFIG,
        fetchImpl: async () => chatResponse(JSON.stringify({ rows: [wrongId] })),
      }),
      (error: unknown) => error instanceof GroqMalformedResponseError,
    );

    const extraKey = { ...makeAiRow({ designation: "6205-2RS" }), matchingTier: "T1" };
    await assert.rejects(
      extractRowsWithGroq(INPUT, {
        config: CONFIG,
        fetchImpl: async () => chatResponse(JSON.stringify({ rows: [extraKey] })),
      }),
      (error: unknown) => error instanceof GroqMalformedResponseError,
    );
  });

  it("reports an HTTP 429 as a rate-limit error with Retry-After", async () => {
    await assert.rejects(
      extractRowsWithGroq(INPUT, {
        config: CONFIG,
        fetchImpl: async () =>
          new Response(JSON.stringify({ error: { message: "rate limited" } }), {
            status: 429,
            headers: { "retry-after": "7" },
          }),
      }),
      (error: unknown) =>
        error instanceof GroqRateLimitError &&
        error.status === 429 &&
        error.retryAfter === "7",
    );
  });

  it("reports a timeout as a timeout error", async () => {
    await assert.rejects(
      extractRowsWithGroq(INPUT, {
        config: { ...CONFIG, timeoutMs: 25 },
        fetchImpl: async (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            const signal = init?.signal;
            const abort = () => {
              const error = new Error("aborted");
              error.name = "AbortError";
              reject(error);
            };
            if (signal?.aborted) abort();
            else signal?.addEventListener("abort", abort, { once: true });
          }),
      }),
      (error: unknown) => error instanceof GroqTimeoutError && error.code === "GROQ_TIMEOUT",
    );
  });

  it("reports other HTTP failures as safe API errors without the key", async () => {
    await assert.rejects(
      extractRowsWithGroq(INPUT, {
        config: CONFIG,
        fetchImpl: async () => new Response("upstream failed", { status: 500 }),
      }),
      (error: unknown) =>
        error instanceof GroqApiError &&
        error.status === 500 &&
        !error.message.includes(CONFIG.apiKey),
    );
  });
});
