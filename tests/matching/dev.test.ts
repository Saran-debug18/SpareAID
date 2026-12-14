// Development tests for the bearing matching engine.
//
// These tests were written together with the engine. They are not the
// held-out set. The held-out set lives in heldout.test.ts and was frozen
// before it was run.
//
// Run: npm run test:matching

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canonicalizeDesignation,
  matchRequest,
  parseBearingDesignation,
} from "../../src/lib/matching/index.ts";
import { crossReference, engineerApproval, part, partWithout } from "./helpers.ts";

const request = () => part("6205-2RS");

describe("parser", () => {
  it("1. extracts base designation, seal, clearance and cage", () => {
    const parsed = parseBearingDesignation("6205-2RS-C3-TN9");

    assert.equal(parsed.ok, true);
    assert.equal(parsed.base, "6205");
    assert.equal(parsed.seal.state, "known");
    assert.equal(parsed.seal.state === "known" ? parsed.seal.value : null, "2RS");
    assert.equal(parsed.clearance.state === "known" ? parsed.clearance.value : null, "C3");
    assert.equal(parsed.cage.state === "known" ? parsed.cage.value : null, "TN9");
    assert.equal(parsed.display, "6205-2RS-C3-TN9");
  });

  it("2. normalizes dash, space and slash separators to one representation", () => {
    const canonical = canonicalizeDesignation("6205-2RS");

    assert.equal(canonicalizeDesignation("6205 2RS"), canonical);
    assert.equal(canonicalizeDesignation("6205/2RS"), canonical);
    assert.equal(parseBearingDesignation("6205 2RS").display, "6205-2RS");
    assert.equal(parseBearingDesignation("6205/2RS").display, "6205-2RS");
  });

  it("3. keeps a slash that is part of the bore code", () => {
    const parsed = parseBearingDesignation("62/22-2RS");

    assert.equal(parsed.base, "62/22");
    assert.equal(parsed.digits, "62");
    assert.equal(parsed.boreCode, "22");
    assert.notEqual(parsed.canonical, canonicalizeDesignation("6222-2RS"));
    assert.equal(canonicalizeDesignation("6222-2RS")?.startsWith("6222-"), true);
  });

  it("8. keeps 2RS and 2RSH apart", () => {
    const standard = parseBearingDesignation("6205-2RS");
    const heavy = parseBearingDesignation("6205-2RSH");

    assert.equal(standard.seal.state === "known" ? standard.seal.value : null, "2RS");
    assert.equal(heavy.seal.state === "known" ? heavy.seal.value : null, "2RSH");
    assert.notEqual(standard.canonical, heavy.canonical);
  });

  it("11. marks two codes for one attribute as ambiguous and keeps it at T4", () => {
    const parsed = parseBearingDesignation("6205-C3-C4");

    assert.equal(parsed.ok, true);
    assert.equal(parsed.unambiguous, false);
    assert.equal(parsed.issues.some((entry) => entry.code === "AMBIGUOUS_SUFFIX"), true);

    const result = matchRequest(request(), [part("6205-C3-C4", { id: "C-6" })]);
    assert.equal(result.matches.length, 0);
    assert.equal(result.unverified[0].tier, "T4");
    assert.equal(result.unverified[0].reason.code, "UNVERIFIED_AMBIGUOUS_DESIGNATION");
  });
});

describe("tier classification", () => {
  it("4. rejects 6205 against 6305", () => {
    const result = matchRequest(request(), [part("6305-2RS", { id: "C-1" })]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.rejected.length, 1);
    assert.equal(result.rejected[0].reason.code, "BASE_DESIGNATION_MISMATCH");
  });

  it("5. reports a seal difference between 2RS and ZZ as T3", () => {
    const result = matchRequest(request(), [part("6205-ZZ", { id: "C-2" })]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.pendingAcknowledgement.length, 1);
    const candidate = result.pendingAcknowledgement[0];
    assert.equal(candidate.tier, "T3");
    assert.equal(candidate.differences[0].attribute, "seal");
  });

  it("6. reports C3 against normal clearance as T3", () => {
    const result = matchRequest(part("6205-2RS-C3"), [part("6205-2RS", { id: "C-3" })]);

    assert.equal(result.pendingAcknowledgement.length, 1);
    const candidate = result.pendingAcknowledgement[0];
    assert.equal(candidate.tier, "T3");
    assert.equal(
      candidate.differences.some((entry) => entry.attribute === "clearance"),
      true,
    );
  });

  it("7. reports 2RS against 2RSH as T3, never T1", () => {
    const result = matchRequest(request(), [part("6205-2RSH", { id: "C-4" })]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.pendingAcknowledgement[0].tier, "T3");
    assert.equal(
      result.pendingAcknowledgement[0].comparisons.find(
        (entry) => entry.attribute === "seal",
      )?.result,
      "differs",
    );
  });

  it("9. blocks T1 when the candidate does not state a width", () => {
    const result = matchRequest(request(), [
      partWithout("6205-2RS", "widthMm"),
    ]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.unverified.length, 1);
    assert.equal(result.unverified[0].tier, "T4");
    assert.equal(result.unverified[0].reason.code, "UNVERIFIED_MISSING_ATTRIBUTES");
    assert.deepEqual(result.unverified[0].missing, ["Width (mm)"]);
  });

  it("10. rejects transposed digits 6205 and 6025", () => {
    const result = matchRequest(request(), [part("6025-2RS", { id: "C-5" })]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.rejected[0].reason.code, "BASE_DESIGNATION_MISMATCH");
  });

  it("12. keeps an unknown suffix at T4", () => {
    const result = matchRequest(request(), [part("6205-2RS-QQ", { id: "C-7" })]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.unverified[0].reason.code, "UNVERIFIED_UNKNOWN_SUFFIX");
  });

  it("13. gives T1 when designation and every attribute are equal", () => {
    const result = matchRequest(request(), [part("6205-2RS", { id: "C-8" })]);

    assert.equal(result.matches.length, 1);
    assert.equal(result.matches[0].tier, "T1");
    assert.equal(result.matches[0].rank, 1);
    assert.equal(result.matches[0].differences.length, 0);
    assert.equal(result.matches[0].reason.code, "EXACT_MATCH");
  });

  it("14. ranks T3 only after engineer acknowledgement", () => {
    const result = matchRequest(part("6205-2RS-C3"), [part("6205-2RS", { id: "C-9" })], {
      engineerAcknowledgement: engineerApproval,
    });

    assert.equal(result.pendingAcknowledgement.length, 0);
    assert.equal(result.matches.length, 1);
    assert.equal(result.matches[0].tier, "T3");
    assert.equal(result.matches[0].rank, 1);
    assert.equal(result.matches[0].acknowledgement?.acknowledgedBy, engineerApproval.acknowledgedBy);
  });

  it("15. hides T3 from normal results without acknowledgement", () => {
    const result = matchRequest(part("6205-2RS-C3"), [part("6205-2RS", { id: "C-10" })]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.pendingAcknowledgement.length, 1);
    assert.equal(result.pendingAcknowledgement[0].visibleInNormalResults, false);
    assert.equal(result.pendingAcknowledgement[0].reason.code, "ACKNOWLEDGEMENT_REQUIRED");
  });

  it("16. gives T2 when a complete cross-reference connects the designations", () => {
    const result = matchRequest(request(), [part("MR205-2RS", { id: "C-11" })], {
      crossReferences: [crossReference()],
    });

    assert.equal(result.matches.length, 1);
    assert.equal(result.matches[0].tier, "T2");
    assert.equal(result.matches[0].evidence?.id, "XR-TEST-1");
  });

  it("17. ignores a cross-reference that has no source link", () => {
    const result = matchRequest(request(), [part("MR205-2RS", { id: "C-12" })], {
      crossReferences: [crossReference({ sourceUrl: "" })],
    });

    assert.equal(result.matches.length, 0);
    assert.equal(result.rejected[0].reason.code, "BASE_DESIGNATION_MISMATCH");
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /missing sourceUrl/);
  });

  // Test 18 used a missing bore. The bore is now derived from the designation,
  // so the fixture uses the width, which no designation rule can give.
  it("18. never ranks or shows a T4 candidate", () => {
    const result = matchRequest(request(), [partWithout("6205-2RS", "widthMm")]);

    assert.equal(result.unverified.length, 1);
    assert.equal(result.unverified[0].rank, null);
    assert.equal(result.unverified[0].visibleInNormalResults, false);
  });

  it("19. reads a brand token but never turns a maker-specific suffix into T1", () => {
    const parsed = parseBearingDesignation("SKF 6205-2RS1");
    assert.equal(
      parsed.manufacturer.state === "known" ? parsed.manufacturer.value : null,
      "SKF",
    );
    assert.equal(parsed.seal.state === "known" ? parsed.seal.value : null, "2RS1");

    const result = matchRequest(request(), [part("SKF 6205-2RS1", { id: "C-13" })]);
    assert.equal(result.matches.length, 0);
    assert.equal(result.pendingAcknowledgement[0].tier, "T3");
  });

  it("20. rejects the same designation when a stated dimension differs", () => {
    const result = matchRequest(request(), [part("6205-2RS", { widthMm: 16 })]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.rejected[0].reason.code, "DIMENSION_CONTRADICTION");
  });
});
