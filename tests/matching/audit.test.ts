// Audit tests for rule set MA-1.2.
//
// This file checks three things that the earlier test sets did not check
// directly:
// 1. Value provenance: a stated value, a convention value and a
//    designation-derived dimension stay distinguishable, and a T1 result does
//    not present a convention value as a stated value.
// 2. Real designations from manufacturer documentation: what the parser reads
//    correctly, and what it does not support yet.
// 3. Tier rules: T1 to T4 keep their gates and rankings.
//
// Run: npm run test:matching:audit
//
// Sources for the real designation examples are listed in
// docs/matching-audit.md. No catalogue equivalence is created here.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  matchRequest,
  parseBearingDesignation,
} from "../../src/lib/matching/index.ts";
import type { AttributeValue, ParsedDesignation } from "../../src/lib/matching/index.ts";
import { crossReference, engineerApproval, part, partWithout } from "./helpers.ts";

const request = () => part("6205-2RS");

function knownOf(value: AttributeValue<string>): string | null {
  return value.state === "known" ? value.value : null;
}

function provenanceOf(value: AttributeValue<string>): string {
  return value.state === "known" ? value.provenance : value.state;
}

function rowOf(result: ReturnType<typeof matchRequest>, candidateId: string, attribute: string) {
  const all = [
    ...result.matches,
    ...result.pendingAcknowledgement,
    ...result.unverified,
    ...result.rejected,
  ];
  const candidate = all.find((entry) => entry.id === candidateId);
  assert.ok(candidate, `candidate ${candidateId} is in the result`);
  return candidate.comparisons.find((entry) => entry.attribute === attribute);
}

describe("provenance of designation attributes", () => {
  it("P1. a written code is stated, an omitted code is a convention", () => {
    const written = parseBearingDesignation("6205-2RS");
    const omitted = parseBearingDesignation("6205");

    assert.equal(provenanceOf(written.seal), "stated");
    assert.equal(provenanceOf(written.clearance), "convention");
    assert.equal(provenanceOf(written.cage), "convention");
    assert.equal(provenanceOf(omitted.seal), "convention");
    assert.equal(provenanceOf(omitted.clearance), "convention");
  });

  it("P2. a stated seal never equals the convention seal", () => {
    const result = matchRequest(request(), [part("6205", { id: "P-2" })]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.pendingAcknowledgement[0].tier, "T3");
    const seal = rowOf(result, "P-2", "seal");
    assert.equal(seal?.result, "differs");
    assert.equal(seal?.requested, "2RS");
    assert.equal(seal?.candidate, "OPEN (by convention)");
  });

  it("P3. an explicit CN equals the convention CN, and the result shows it", () => {
    const result = matchRequest(part("6205-CN"), [part("6205", { id: "P-3" })]);

    assert.equal(result.matches.length, 1);
    assert.equal(result.matches[0].tier, "T1");
    const clearance = rowOf(result, "P-3", "clearance");
    assert.equal(clearance?.result, "equal");
    assert.equal(clearance?.requested, "CN");
    assert.equal(clearance?.candidate, "CN (by convention)");
  });

  it("P4. a T1 that rests on conventions does not claim the values are stated", () => {
    const result = matchRequest(part("6205"), [part("6205", { id: "P-4" })]);

    assert.equal(result.matches[0].tier, "T1");
    const message = result.matches[0].reason.message;
    assert.doesNotMatch(message, /every required attribute is stated/);
    assert.match(message, /written convention/);
    assert.match(message, /Seal \/ shield/);
    assert.match(message, /Clearance/);
    assert.match(message, /Cage/);
  });

  it("P5. a T1 with only written codes says the attributes are stated", () => {
    const result = matchRequest(part("6205-2RS-C3-TN9"), [
      part("6205-2RS-C3-TN9", { id: "P-5" }),
    ]);

    assert.equal(result.matches[0].tier, "T1");
    assert.match(result.matches[0].reason.message, /stated and equal/);
  });

  it("P6. an omitted cage code never equals a stated cage", () => {
    const result = matchRequest(part("6205-2RS-TN9"), [
      part("6205-2RS", { id: "P-6" }),
    ]);

    assert.equal(result.pendingAcknowledgement[0].tier, "T3");
    const cage = rowOf(result, "P-6", "cage");
    assert.equal(cage?.result, "differs");
    assert.equal(cage?.candidate, "NO-CODE (by convention)");
  });

  it("P7. a stated bore and a derived bore stay distinguishable and equal", () => {
    const result = matchRequest(part("6205-2RS"), [
      partWithout("6205-2RS", "boreMm"),
    ]);

    assert.equal(result.matches[0].tier, "T1");
    const bore = result.matches[0].comparisons.find(
      (entry) => entry.attribute === "boreMm",
    );
    assert.equal(bore?.requested, "25 (stated)");
    assert.equal(bore?.candidate, "25 (derived from the designation)");
    assert.equal(bore?.result, "equal");
  });

  it("P8. a stated dimension with no source stays unknown and blocks T1", () => {
    const result = matchRequest(request(), [
      partWithout("6205-2RS", "widthMm", { id: "P-8" }),
    ]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.unverified[0].tier, "T4");
    const width = rowOf(result, "P-8", "widthMm");
    assert.equal(width?.candidate, "not stated");
  });

  it("P9. two records that both state the same wrong bore are still rejected", () => {
    const result = matchRequest(request(), [
      part("6205-2RS", { id: "P-9", boreMm: 30 }),
    ]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.rejected[0].reason.code, "DIMENSION_CONTRADICTION");
  });

  it("P10. a stated bore that agrees with the designation is not rejected", () => {
    const result = matchRequest(request(), [
      part("6205-2RS", { id: "P-10", boreMm: 25 }),
    ]);

    assert.equal(result.matches.length, 1);
    assert.equal(result.matches[0].tier, "T1");
  });

  it("P11. a brand token is stated, not a convention", () => {
    const parsed = parseBearingDesignation("SKF 6205-2RS");

    assert.equal(provenanceOf(parsed.manufacturer), "stated");
    assert.equal(knownOf(parsed.manufacturer), "SKF");
  });
});

describe("real manufacturer designations", () => {
  const supported: Array<{
    text: string;
    base: string;
    seal?: string;
    clearance?: string;
    cage?: string;
    other?: string[];
  }> = [
    // SKF deep groove ball bearing designation system.
    { text: "6205-2RS1", base: "6205", seal: "2RS1" },
    { text: "6205-2RSH/C3", base: "6205", seal: "2RSH", clearance: "C3" },
    { text: "6205-2RSL", base: "6205", seal: "2RSL" },
    { text: "6319/C3", base: "6319", clearance: "C3" },
    { text: "W 6008-2Z", base: "W6008", seal: "2Z" },
    { text: "NU 2212 ECP", base: "NU2212", other: ["ECP"] },
    // NSK deep groove ball bearing suffixes.
    { text: "6205 DDU", base: "6205", seal: "DDU" },
    { text: "6208 ZZ C3", base: "6208", seal: "ZZ", clearance: "C3" },
    // NSK single-row angular contact and cylindrical roller forms.
    { text: "N 206", base: "N206" },
  ];

  for (const example of supported) {
    it(`R1. reads ${example.text}`, () => {
      const parsed: ParsedDesignation = parseBearingDesignation(example.text);

      assert.equal(parsed.ok, true);
      assert.equal(parsed.base, example.base);
      assert.equal(parsed.unknownSuffixes.length, 0);
      if (example.seal) assert.equal(knownOf(parsed.seal), example.seal);
      if (example.clearance) assert.equal(knownOf(parsed.clearance), example.clearance);
      if (example.cage) assert.equal(knownOf(parsed.cage), example.cage);
      if (example.other) {
        assert.deepEqual(
          parsed.otherSuffixes.map((token) => token.code),
          example.other,
        );
      }
    });
  }

  it("R2. a brand joined to the designation is read as a brand, not as part of the base", () => {
    const parsed = parseBearingDesignation("SKF6205-2RS");

    assert.equal(parsed.base, "6205");
    assert.equal(knownOf(parsed.manufacturer), "SKF");
    assert.equal(knownOf(parsed.seal), "2RS");
  });

  const unsupported: Array<{ text: string; maker: string; why: string }> = [
    { text: "6205-2RSR", maker: "FAG", why: "FAG contact seal code is not in the table" },
    { text: "6205-2RZ", maker: "SKF", why: "SKF non-contact seal code is not in the table" },
    { text: "6205VV", maker: "NSK", why: "NSK non-contact seal code is not in the table" },
    { text: "6205CM", maker: "NSK", why: "NSK electric motor clearance code is not in the table" },
    { text: "6205-2RS1TN9", maker: "SKF", why: "two suffixes are written together" },
    { text: "6205.C3", maker: "(any)", why: "a dot is not a separator" },
  ];

  for (const example of unsupported) {
    it(`R3. ${example.text} (${example.maker}) is kept at T4, not guessed`, () => {
      const parsed = parseBearingDesignation(example.text);

      assert.equal(parsed.ok, true);
      assert.equal(parsed.unknownSuffixes.length > 0, true, example.why);

      const result = matchRequest(request(), [
        part(example.text, { id: "R-3" }),
      ]);
      assert.equal(result.matches.length, 0);
      assert.equal(result.pendingAcknowledgement.length, 0);
      assert.equal(result.unverified[0].reason.code, "UNVERIFIED_UNKNOWN_SUFFIX");
    });
  }

  it("R3b. FAG 22210-E1 stays at T4, not guessed", () => {
    // 22210 boundary dimensions: 50 x 90 x 23 mm.
    const dims = { boreMm: 50, outerDiameterMm: 90, widthMm: 23 };
    const result = matchRequest(part("22210-E", dims), [
      part("22210-E1", { id: "R-3b", ...dims }),
    ]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.pendingAcknowledgement.length, 0);
    assert.equal(result.unverified[0].reason.code, "UNVERIFIED_UNKNOWN_SUFFIX");
  });

  it("R4. the SKF E2 prefix with a dot is not parsed", () => {
    const parsed = parseBearingDesignation("E2.6205-2Z");

    assert.equal(parsed.ok, false);
    assert.equal(parsed.issues[0].code, "UNPARSABLE");
  });

  it("R5. a sealed self-aligning ball bearing keeps its seal as a difference", () => {
    const open = matchRequest(
      part("2208", { boreMm: 40, outerDiameterMm: 80, widthMm: 18 }),
      [part("2208", { id: "R-5a", boreMm: 40, outerDiameterMm: 80, widthMm: 18 })],
    );
    assert.equal(open.matches[0].tier, "T1");

    const sealed = matchRequest(
      part("2208", { boreMm: 40, outerDiameterMm: 80, widthMm: 18 }),
      [part("2208-2RS", { id: "R-5b", boreMm: 40, outerDiameterMm: 80, widthMm: 18 })],
    );
    assert.equal(sealed.matches.length, 0);
    assert.equal(sealed.pendingAcknowledgement[0].tier, "T3");
  });
});

describe("tier gates", () => {
  it("T1. T1, T2 and T3 keep their order and their gates in one result", () => {
    const result = matchRequest(request(), [
      part("6205-2RS", { id: "V-T1" }),
      part("MR205-2RS", { id: "V-T2" }),
      part("6205-ZZ", { id: "V-T3" }),
      part("6205-2RS-QQ", { id: "V-T4" }),
    ], { crossReferences: [crossReference()] });

    assert.deepEqual(
      result.matches.map((entry) => [entry.id, entry.tier, entry.rank]),
      [
        ["V-T1", "T1", 1],
        ["V-T2", "T2", 2],
      ],
    );
    assert.equal(result.pendingAcknowledgement[0].id, "V-T3");
    assert.equal(result.pendingAcknowledgement[0].rank, null);
    assert.equal(result.pendingAcknowledgement[0].visibleInNormalResults, false);
    assert.equal(result.unverified[0].id, "V-T4");
    assert.equal(result.unverified[0].rank, null);
    assert.equal(result.unverified[0].visibleInNormalResults, false);
  });

  it("T2. T4 stays unranked when a T1 candidate is in the same result", () => {
    const result = matchRequest(request(), [
      partWithout("6205-2RS", "widthMm"),
      part("6205-2RS", { id: "V-T1b" }),
    ]);

    assert.equal(result.matches[0].rank, 1);
    assert.equal(result.unverified.length, 1);
    assert.equal(result.unverified[0].rank, null);
  });

  it("T3. an acknowledgement that is not marked true does not release T3", () => {
    const result = matchRequest(part("6205-2RS-C3"), [part("6205-2RS", { id: "V-T3b" })], {
      engineerAcknowledgement: {
        acknowledged: false,
        acknowledgedBy: "engineer@example.invalid",
      },
    });

    assert.equal(result.matches.length, 0);
    assert.equal(result.pendingAcknowledgement.length, 1);
    assert.equal(result.pendingAcknowledgement[0].acknowledgement, null);
  });

  it("T8. an acknowledgement with no name or time does not release T3", () => {
    const result = matchRequest(part("6205-2RS-C3"), [part("6205-2RS", { id: "V-T8" })], {
      engineerAcknowledgement: { acknowledged: true },
    });

    assert.equal(result.matches.length, 0);
    assert.equal(result.pendingAcknowledgement.length, 1);
    assert.equal(result.pendingAcknowledgement[0].acknowledgement, null);
  });

  it("T9. an acknowledgement with a name but no valid time does not release T3", () => {
    const result = matchRequest(part("6205-2RS-C3"), [part("6205-2RS", { id: "V-T9" })], {
      engineerAcknowledgement: {
        acknowledged: true,
        acknowledgedBy: "engineer@example.invalid",
        acknowledgedAt: "not a date",
      },
    });

    assert.equal(result.matches.length, 0);
    assert.equal(result.pendingAcknowledgement.length, 1);
  });

  it("T4. an unknown suffix blocks T1 even when every other attribute agrees", () => {
    const result = matchRequest(request(), [part("6205-2RS-QQ", { id: "V-T4b" })]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.pendingAcknowledgement.length, 0);
    assert.equal(result.unverified[0].reason.code, "UNVERIFIED_UNKNOWN_SUFFIX");
  });

  it("T5. a stated dimension difference rejects instead of ranking", () => {
    const result = matchRequest(request(), [part("6205-2RS", { id: "V-DIM", widthMm: 17 })]);

    assert.equal(result.matches.length, 0);
    assert.equal(result.rejected[0].reason.code, "DIMENSION_CONTRADICTION");
  });

  it("T6. T2 needs a complete record and keeps the acknowledgement rule", () => {
    const complete = matchRequest(request(), [part("MR205-2RS", { id: "V-T2b" })], {
      crossReferences: [crossReference()],
    });
    assert.equal(complete.matches[0].tier, "T2");

    const incomplete = matchRequest(request(), [part("MR205-2RS", { id: "V-T2c" })], {
      crossReferences: [crossReference({ publishedBy: "" })],
    });
    assert.equal(incomplete.matches.length, 0);
    assert.equal(incomplete.rejected[0].reason.code, "BASE_DESIGNATION_MISMATCH");
    assert.equal(incomplete.warnings.length, 1);
  });

  it("T7. a T3 with an acknowledgement is ranked below T1 and T2", () => {
    const result = matchRequest(
      request(),
      [
        part("6205-ZZ", { id: "V-T3c" }),
        part("6205-2RS", { id: "V-T1c" }),
      ],
      { engineerAcknowledgement: engineerApproval },
    );

    assert.deepEqual(
      result.matches.map((entry) => [entry.id, entry.tier, entry.rank]),
      [
        ["V-T1c", "T1", 1],
        ["V-T3c", "T3", 2],
      ],
    );
  });
});
