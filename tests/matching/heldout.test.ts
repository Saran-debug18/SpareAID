// Held-out tests for the bearing matching engine.
//
// FREEZE RULE: this file was committed before its first run. Its commit hash is
// recorded in docs/matching.md. Do not edit it to make the engine pass, and do
// not change the engine because of a failure here without writing down the
// failure first.
//
// Run: npm run test:matching:heldout

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MatchingInputError,
  canonicalizeDesignation,
  matchRequest,
  parseBearingDesignation,
} from "../../src/lib/matching/index.ts";
import { crossReference, engineerApproval, part, partWithout } from "./helpers.ts";

const request = () => part("6205-2RS");

describe("held-out: designation identity", () => {
  it("H1. a different size series is rejected, not qualified", () => {
    const result = matchRequest(request(), [part("6305-2RS", { id: "H-1" })]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.pendingAcknowledgement.length, 0);
    assert.equal(result.rejected.length, 1);
    assert.equal(result.rejected[0].tier, "T4");
  });

  it("H2. ZZ and 2RS are different seal codes", () => {
    const shielded = parseBearingDesignation("6205-ZZ");
    const sealed = parseBearingDesignation("6205-2RS");

    assert.notEqual(shielded.canonical, sealed.canonical);
    assert.equal(
      shielded.seal.state === "known" ? shielded.seal.value : null,
      "ZZ",
    );
  });

  it("H3. 2Z and ZZ are kept apart because the codes differ", () => {
    const result = matchRequest(part("6205-ZZ"), [part("6205-2Z", { id: "H-3" })]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.pendingAcknowledgement[0].tier, "T3");
  });

  it("H4. slash separator gives the same identity as a dash", () => {
    assert.equal(
      canonicalizeDesignation("6205/2RS"),
      canonicalizeDesignation("6205-2RS"),
    );
  });

  it("H5. a bore slash stays in the base designation", () => {
    const parsed = parseBearingDesignation("62/22");

    assert.equal(parsed.base, "62/22");
    assert.equal(parsed.digits, "62");
    assert.equal(parsed.boreCode, "22");
    assert.equal(parsed.display, "62/22");
  });

  it("H6. 6222 is not 62/22", () => {
    const result = matchRequest(part("6222-2RS"), [part("62/22-2RS", { id: "H-6" })]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.rejected[0].reason.code, "BASE_DESIGNATION_MISMATCH");
  });

  it("H7. C2 against C3 is a qualified alternative", () => {
    const result = matchRequest(part("6205-2RS-C2"), [part("6205-2RS-C3", { id: "H-7" })]);

    assert.equal(result.pendingAcknowledgement.length, 1);
    assert.equal(result.pendingAcknowledgement[0].tier, "T3");
    assert.equal(
      result.pendingAcknowledgement[0].differences.some(
        (entry) => entry.attribute === "clearance",
      ),
      true,
    );
  });

  it("H8. an unknown clearance-like code is not treated as a clearance", () => {
    const parsed = parseBearingDesignation("6205-2RS-C9");

    assert.equal(parsed.clearance.state === "known" ? parsed.clearance.value : null, "CN");
    assert.deepEqual(
      parsed.unknownSuffixes.map((token) => token.code),
      ["C9"],
    );

    const result = matchRequest(request(), [part("6205-2RS-C9", { id: "H-8" })]);
    assert.equal(result.unverified[0].reason.code, "UNVERIFIED_UNKNOWN_SUFFIX");
  });

  it("H9. a missing outer diameter blocks T1", () => {
    const result = matchRequest(request(), [
      partWithout("6205-2RS", "outerDiameterMm"),
    ]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.unverified[0].tier, "T4");
    assert.deepEqual(result.unverified[0].missing, ["Outer diameter (mm)"]);
  });

  it("H10. an empty designation is reported, not guessed", () => {
    const parsed = parseBearingDesignation("   ");

    assert.equal(parsed.ok, false);
    assert.equal(parsed.base, null);
    assert.equal(parsed.issues[0].code, "EMPTY");
  });

  it("H11. free text is unparsable", () => {
    const parsed = parseBearingDesignation("BRG-UNKNOWN");

    assert.equal(parsed.ok, false);
    assert.equal(parsed.issues[0].code, "UNPARSABLE");
    assert.equal(parsed.canonical, null);
  });
});

describe("held-out: tiers and evidence", () => {
  it("H12. the same generic designation from another maker is T1 and flagged", () => {
    const result = matchRequest(part("SKF 6205-2RS"), [part("FAG 6205-2RS", { id: "H-12" })]);

    assert.equal(result.matches.length, 1);
    assert.equal(result.matches[0].tier, "T1");
    const manufacturerRow = result.matches[0].comparisons.find(
      (entry) => entry.attribute === "manufacturer",
    );
    assert.equal(manufacturerRow?.result, "differs");
  });

  it("H13. a cross-reference with a non-http link is ignored", () => {
    const result = matchRequest(request(), [part("MR205-2RS", { id: "H-13" })], {
      crossReferences: [crossReference({ sourceUrl: "ftp://example.invalid/table.pdf" })],
    });

    assert.equal(result.matches.length, 0);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /not an http/);
  });

  it("H14. a cross-reference for another pair does not lift a candidate to T2", () => {
    const result = matchRequest(part("6206-2RS"), [part("MR305-2RS", { id: "H-14" })], {
      crossReferences: [crossReference()],
    });

    assert.equal(result.matches.length, 0);
    assert.equal(result.rejected[0].reason.code, "BASE_DESIGNATION_MISMATCH");
    assert.equal(result.warnings.length, 0);
  });

  it("H15. the acknowledgement record is kept on the result", () => {
    const result = matchRequest(part("6205-2RS-C3"), [part("6205-2RS", { id: "H-15" })], {
      engineerAcknowledgement: engineerApproval,
    });

    assert.equal(result.matches[0].tier, "T3");
    assert.equal(result.matches[0].acknowledgement?.acknowledgedAt, engineerApproval.acknowledgedAt);
    assert.equal(result.matches[0].acknowledgement?.note, engineerApproval.note);
  });

  it("H16. a cage difference needs engineer opt-in", () => {
    const result = matchRequest(part("6205-2RS-TN9"), [part("6205-2RS-M", { id: "H-16" })]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.pendingAcknowledgement[0].tier, "T3");
    assert.equal(
      result.pendingAcknowledgement[0].differences[0].attribute,
      "cage",
    );
  });

  it("H17. suffix order does not change the identity", () => {
    assert.equal(
      canonicalizeDesignation("6205-C3-2RS"),
      canonicalizeDesignation("6205-2RS C3"),
    );
  });

  it("H18. a space before the letters of a designation does not change the identity", () => {
    assert.equal(
      canonicalizeDesignation("NU 206 ECP"),
      canonicalizeDesignation("NU206-ECP"),
    );
  });

  it("H19. an unverified candidate is never ranked", () => {
    const result = matchRequest(request(), [
      partWithout("6205-2RS", "widthMm"),
      part("6205-2RS", { id: "H-19b" }),
    ]);

    assert.equal(result.matches.length, 1);
    assert.equal(result.matches[0].rank, 1);
    assert.equal(result.unverified[0].rank, null);
    assert.equal(result.unverified[0].visibleInNormalResults, false);
  });

  it("H20. an unusable request stops the run instead of matching", () => {
    assert.throws(
      () => matchRequest(part("not a bearing"), [part("6205-2RS")]),
      (error: unknown) =>
        error instanceof MatchingInputError && /cannot be parsed/.test(error.message),
    );
  });
});
