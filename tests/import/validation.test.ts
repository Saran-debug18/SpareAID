import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  storedFromGroqRow,
  type GroqExtractedRow,
} from "../../src/lib/groq/schema.ts";
import { validateExtractedRow } from "../../src/lib/import/validation.ts";

function aiRow(overrides: Partial<GroqExtractedRow> = {}): GroqExtractedRow {
  const base: GroqExtractedRow = {
    rowId: "row-1",
    partDescription: "SKF 6205-2RS NEW qty 5 pcs",
    manufacturer: "SKF",
    designation: "6205-2RS",
    manufacturerPartNumber: null,
    category: null,
    quantity: 5,
    unit: "pcs",
    condition: "NEW",
    boreMm: 25,
    outerDiameterMm: 52,
    widthMm: 15,
    binLocation: null,
    additionalSpecifications: null,
    fieldBasis: {
      partDescription: "stated",
      manufacturer: "stated",
      designation: "stated",
      manufacturerPartNumber: "unknown",
      category: "unknown",
      quantity: "stated",
      unit: "stated",
      condition: "stated",
      boreMm: "stated",
      outerDiameterMm: "stated",
      widthMm: "stated",
      binLocation: "unknown",
      additionalSpecifications: "unknown",
    },
    confidence: 0.92,
    warnings: [],
    ...overrides,
  };
  return base;
}

describe("extraction validation", () => {
  it("passes a complete stated row with high confidence", () => {
    const stored = storedFromGroqRow(aiRow(), "test-model");
    const result = validateExtractedRow(stored);
    assert.equal(result.validationStatus, "VALID");
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.inferredFields, []);
  });

  it("keeps unknown optional fields null and warns about missing dimensions", () => {
    const row = aiRow({
      manufacturerPartNumber: "not a number",
      boreMm: null,
      outerDiameterMm: null,
      widthMm: null,
      fieldBasis: {
        ...aiRow().fieldBasis,
        manufacturerPartNumber: "stated",
        boreMm: "unknown",
        outerDiameterMm: "unknown",
        widthMm: "unknown",
      },
    });
    row.boreMm = null;
    row.outerDiameterMm = null;
    row.widthMm = null;
    const stored = storedFromGroqRow(row, "test-model");
    assert.equal(stored.outerDiameterMm, null);
    assert.equal(stored.fieldBasis.boreMm, "unknown");
    const result = validateExtractedRow(stored);
    assert.equal(result.validationStatus, "WARNINGS");
    assert.equal(result.errors.length, 0);
    assert.ok(result.warnings.some((warning) => warning.includes("No boundary dimensions")));
  });

  it("blocks missing designation, manufacturer, quantity and condition", () => {
    const row = aiRow({
      designation: null,
      manufacturer: null,
      quantity: null,
      condition: null,
      fieldBasis: {
        ...aiRow().fieldBasis,
        designation: "unknown",
        manufacturer: "unknown",
        quantity: "unknown",
        condition: "unknown",
      },
    });
    const stored = storedFromGroqRow(row, "test-model");
    const result = validateExtractedRow(stored);
    assert.equal(result.validationStatus, "INVALID");
    assert.ok(result.errors.some((message) => message.includes("Designation is missing")));
    assert.ok(result.errors.some((message) => message.includes("Manufacturer is missing")));
    assert.ok(result.errors.some((message) => message.includes("Quantity is missing")));
    assert.ok(result.errors.some((message) => message.includes("Condition is missing")));
  });

  it("marks inferred values for explicit confirmation", () => {
    const row = aiRow({
      boreMm: 25,
      outerDiameterMm: null,
      widthMm: null,
      fieldBasis: {
        ...aiRow().fieldBasis,
        boreMm: "inferred",
        outerDiameterMm: "unknown",
        widthMm: "unknown",
      },
    });
    const stored = storedFromGroqRow(row, "test-model");
    const result = validateExtractedRow(stored);
    assert.deepEqual(result.inferredFields, ["boreMm"]);
    assert.equal(result.validationStatus, "WARNINGS");
    assert.ok(result.warnings.some((warning) => warning.includes("inferred by AI")));
  });

  it("flags zero quantity and low confidence without inventing values", () => {
    const stored = storedFromGroqRow(
      aiRow({ quantity: 0, confidence: 0.4, fieldBasis: { ...aiRow().fieldBasis, quantity: "stated" } }),
      "test-model",
    );
    const result = validateExtractedRow(stored);
    assert.ok(result.warnings.some((warning) => warning.includes("Quantity is zero")));
    assert.ok(result.warnings.some((warning) => warning.includes("confidence")));
  });
});
