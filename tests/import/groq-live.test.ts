import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractRowsWithGroq, GroqConfigError } from "../../src/lib/groq/client.ts";
import { getGroqConfig } from "../../src/lib/groq/config.ts";
import { storedFromGroqRow } from "../../src/lib/groq/schema.ts";
import { validateExtractedRow } from "../../src/lib/import/validation.ts";

try {
  process.loadEnvFile(".env");
} catch {
  // Environment variables can come from the shell instead.
}

/**
 * Small real Groq smoke test.
 *
 * This is skipped when GROQ_API_KEY is absent. It makes one live request with
 * two rows and checks that the response matches the strict schema. It never
 * prints the key.
 */
describe("Groq live API smoke test", () => {
  it("extracts one stated row and leaves unstated values null", async (t) => {
    let config;
    try {
      config = getGroqConfig();
    } catch (error) {
      if (error instanceof GroqConfigError) {
        t.skip("GROQ_API_KEY or GROQ_MODEL is not configured; live Groq smoke test skipped.");
        return;
      }
      throw error;
    }

    const rows = await extractRowsWithGroq(
      [
        {
          rowId: "smoke-1",
          rowNumber: 2,
          rawText:
            "SKF 6205-2RS NEW qty 5 pcs bore 25 mm outer diameter 52 mm width 15 mm bin A-01",
          rawData: {
            columns: {
              Description:
                "SKF 6205-2RS NEW qty 5 pcs bore 25 mm outer diameter 52 mm width 15 mm bin A-01",
            },
          },
        },
        {
          rowId: "smoke-2",
          rowNumber: 3,
          rawText: "FAG 6305-2RS",
          rawData: { columns: { Description: "FAG 6305-2RS" } },
        },
      ],
      { config },
    );

    assert.equal(rows.length, 2);
    assert.deepEqual(
      rows.map((row) => row.rowId),
      ["smoke-1", "smoke-2"],
    );

    const first = rows[0];
    assert.match(String(first.designation).toUpperCase(), /6205/);
    assert.equal(String(first.manufacturer).toUpperCase(), "SKF");
    assert.equal(first.quantity, 5);
    assert.equal(first.condition, "NEW");
    assert.equal(first.boreMm, 25);
    assert.equal(first.outerDiameterMm, 52);
    assert.equal(first.widthMm, 15);
    assert.equal(first.fieldBasis.boreMm, "stated");
    assert.ok(first.confidence >= 0 && first.confidence <= 1);

    const second = rows[1];
    assert.match(String(second.designation).toUpperCase(), /6305/);
    assert.equal(String(second.manufacturer).toUpperCase(), "FAG");
    assert.equal(second.quantity, null, "an unstated quantity stays null");
    assert.equal(second.condition, null, "an unstated condition stays null");
    assert.equal(second.boreMm, null);
    assert.equal(second.outerDiameterMm, null, "OD must not be derived from the designation");
    assert.equal(second.widthMm, null, "width must not be derived from the designation");
    assert.equal(second.fieldBasis.outerDiameterMm, "unknown");
    assert.equal(second.fieldBasis.widthMm, "unknown");

    const firstValidation = validateExtractedRow(
      storedFromGroqRow(first, config.model),
    );
    assert.equal(firstValidation.errors.length, 0, firstValidation.errors.join("; "));

    const secondValidation = validateExtractedRow(
      storedFromGroqRow(second, config.model),
    );
    assert.ok(
      secondValidation.errors.some((message) => message.includes("Quantity is missing")),
      "the incomplete row is blocked by server validation",
    );
    assert.ok(
      secondValidation.errors.some((message) => message.includes("Condition is missing")),
      "the incomplete row needs a condition before approval",
    );
  });
});
