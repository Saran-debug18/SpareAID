// Attribute semantics tests.
//
// These tests prove two rules:
// 1. A missing suffix or field never becomes a known engineering attribute
//    unless a written, applicable designation convention gives the value.
// 2. A designation establishes a bore diameter. It does not establish the
//    outer diameter or the width.
//
// Run: npm run test:matching:attributes

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MatchingInputError,
  boreFromDesignation,
  matchRequest,
  parseBearingDesignation,
} from "../../src/lib/matching/index.ts";
import { part, partWithout } from "./helpers.ts";

const request = () => part("6205-2RS");

describe("omitted suffixes never become an invented attribute", () => {
  it("A1. a ball bearing with no seal code is open, and the result says why", () => {
    const parsed = parseBearingDesignation("6205");

    assert.equal(parsed.seal.state, "known");
    assert.equal(parsed.seal.state === "known" ? parsed.seal.value : null, "OPEN");
    assert.match(
      parsed.seal.state === "known" ? parsed.seal.source : "",
      /designation convention/,
    );
  });

  it("A2. a roller bearing has no seal position, so the seal does not become OPEN", () => {
    const parsed = parseBearingDesignation("NU206-ECP");

    assert.equal(parsed.seal.state, "not_applicable");
    assert.notEqual(parsed.seal.state, "known");
  });

  it("A3. a roller bearing still reaches T1 without an invented seal", () => {
    const result = matchRequest(
      part("NU206-ECP", { boreMm: 30, outerDiameterMm: 62, widthMm: 16 }),
      [part("NU 206 ECP", { id: "A-3", boreMm: 30, outerDiameterMm: 62, widthMm: 16 })],
    );

    assert.equal(result.matches.length, 1);
    assert.equal(result.matches[0].tier, "T1");
  });

  it("A4. a seal code on a roller bearing is a difference, not an equal value", () => {
    const result = matchRequest(
      part("NU206", { boreMm: 30, outerDiameterMm: 62, widthMm: 16 }),
      [part("NU206-2RS", { id: "A-4", boreMm: 30, outerDiameterMm: 62, widthMm: 16 })],
    );

    assert.equal(result.matches.length, 0);
    assert.equal(result.pendingAcknowledgement[0].tier, "T3");
  });

  it("A5. an omitted cage code never equals a stated cage", () => {
    const result = matchRequest(part("6205-2RS-TN9"), [part("6205-2RS", { id: "A-5" })]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.pendingAcknowledgement[0].tier, "T3");
    const cageRow = result.pendingAcknowledgement[0].comparisons.find(
      (entry) => entry.attribute === "cage",
    );
    assert.equal(cageRow?.result, "differs");
  });

  it("A6. two records that both omit the width do not match", () => {
    const result = matchRequest(part("6205-2RS", { widthMm: null }), [
      partWithout("6205-2RS", "widthMm"),
    ]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.unverified.length, 1);
    assert.equal(result.unverified[0].tier, "T4");
    assert.equal(result.unverified[0].reason.code, "UNVERIFIED_MISSING_ATTRIBUTES");
    assert.deepEqual(result.unverified[0].missing, ["Width (mm)"]);
  });

  it("A7. an omitted cage code is shown as unknown to the record reader, not as a cage", () => {
    const parsed = parseBearingDesignation("6205-2RS");

    assert.equal(parsed.cage.state, "known");
    assert.equal(
      parsed.cage.state === "known" ? parsed.cage.value : null,
      "NO-CODE",
    );
    assert.match(
      parsed.cage.state === "known" ? parsed.cage.source : "",
      /not identified/,
    );
  });
});

describe("dimension sources", () => {
  it("A8. the bore comes from the designation when the record omits it", () => {
    const result = matchRequest(request(), [partWithout("6205-2RS", "boreMm")]);

    assert.equal(result.matches.length, 1);
    assert.equal(result.matches[0].tier, "T1");
    const boreRow = result.matches[0].comparisons.find(
      (entry) => entry.attribute === "boreMm",
    );
    assert.match(boreRow?.candidate ?? "", /derived from the designation/);
  });

  it("A9. the outer diameter and the width are never derived", () => {
    const result = matchRequest(request(), [partWithout("6205-2RS", "outerDiameterMm")]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.unverified[0].tier, "T4");
    assert.deepEqual(result.unverified[0].missing, ["Outer diameter (mm)"]);
    const row = result.unverified[0].comparisons.find(
      (entry) => entry.attribute === "outerDiameterMm",
    );
    assert.equal(row?.candidate, "not stated");
  });

  it("A10. a stated bore that its own designation contradicts is rejected", () => {
    const result = matchRequest(request(), [
      part("6205-2RS", { id: "A-10", boreMm: 30 }),
    ]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.rejected.length, 1);
    assert.equal(result.rejected[0].reason.code, "DIMENSION_CONTRADICTION");
  });

  it("A11. a request whose bore contradicts its own designation stops the run", () => {
    assert.throws(
      () => matchRequest(part("6205-2RS", { boreMm: 30 }), [request()]),
      (error: unknown) =>
        error instanceof MatchingInputError && /contradicts/.test(error.message),
    );
  });

  it("A12. the bore rule reads the slash code and the last two digits", () => {
    assert.equal(boreFromDesignation(parseBearingDesignation("62/22-2RS")).value, 22);
    assert.equal(boreFromDesignation(parseBearingDesignation("6222-2RS")).value, 110);
    assert.equal(boreFromDesignation(parseBearingDesignation("6205-2RS")).value, 25);
    assert.equal(boreFromDesignation(parseBearingDesignation("NU206")).value, 30);
  });

  it("A13. a two-digit base alone gives no bore", () => {
    const parsed = parseBearingDesignation("62");

    assert.equal(parsed.base, "62");
    assert.equal(boreFromDesignation(parsed).value, null);
  });
});
