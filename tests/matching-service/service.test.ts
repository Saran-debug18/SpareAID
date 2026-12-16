// Service tests for the request-to-match integration.
//
// These tests use an in-memory repository. They prove the service rules, the
// database-to-engine adapter and the response shape. They do not prove that
// PostgreSQL works: that is tests/api.matching.test.mjs.
//
// Run: npm run test:matching-service

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MatchRequestNotFoundError,
  MatchServiceInputError,
  createMatchService,
} from "../../src/lib/matching-service/service.ts";
import type {
  AcknowledgementRecord,
  InventoryRow,
  MatchRepository,
  RequestRow,
  StoredAcknowledgement,
} from "../../src/lib/matching-service/repository.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-14T12:00:00.000Z");

function requestRow(overrides: Partial<RequestRow> = {}): RequestRow {
  return {
    id: "req-1",
    reference: "SR-TEST0001",
    designation: "6205-2RS",
    normalizedDesignation: "6205-2RS",
    manufacturer: null,
    boreMm: 25,
    outerDiameterMm: 52,
    widthMm: 15,
    quantity: 4,
    urgency: "LINE_STOPPED",
    status: "SOURCING",
    machineLine: "Line 4",
    neededBy: null,
    createdAt: new Date("2026-12-13T09:00:00.000Z"),
    requester: { email: "engineer@example.invalid" },
    ...overrides,
  };
}

function inventoryRow(overrides: Partial<InventoryRow> = {}): InventoryRow {
  return {
    id: "inv-1",
    holderId: "holder-1",
    designation: "6205-2RS",
    normalizedDesignation: "6205-2RS",
    manufacturer: "Nordwerk",
    boreMm: 25,
    outerDiameterMm: 52,
    widthMm: 15,
    condition: "NEW",
    recordedQuantity: 5,
    confirmedQuantity: 5,
    reservedQuantity: 0,
    recordedAt: new Date(NOW.getTime() - 2 * DAY),
    lastVerifiedAt: new Date(NOW.getTime() - 1 * DAY),
    updatedAt: new Date(NOW.getTime() - 1 * DAY),
    holder: {
      id: "holder-1",
      code: "TST-0001",
      name: "Test Holder",
      area: "North estate",
      city: "Hamburg",
      country: "DE",
      active: true,
    },
    ...overrides,
  };
}

type FakeOptions = {
  request?: RequestRow | null;
  inventory?: InventoryRow[];
  inactiveCount?: number;
  failWith?: Error;
  storedAcknowledgement?: StoredAcknowledgement | null;
};

function fakeRepository(options: FakeOptions = {}) {
  const audits: AcknowledgementRecord[] = [];
  const request = options.request === undefined ? requestRow() : options.request;
  const inventory = options.inventory ?? [inventoryRow()];

  const repository: MatchRepository = {
    async findRequest(id: string) {
      if (options.failWith) throw options.failWith;
      if (!request || request.id !== id) return null;
      return request;
    },
    async listInventoryForMatching() {
      if (options.failWith) throw options.failWith;
      return inventory;
    },
    async countInactiveHolderInventory() {
      return options.inactiveCount ?? 0;
    },
    async recordAcknowledgement(record: AcknowledgementRecord) {
      audits.push(record);
    },
    async findAcknowledgement() {
      return options.storedAcknowledgement ?? null;
    },
  };

  return { repository, audits };
}

function service(options: FakeOptions = {}, serviceOptions: { staleAfterDays?: number } = {}) {
  const fake = fakeRepository(options);
  return {
    ...fake,
    matches: createMatchService(fake.repository, {
      now: () => NOW,
      staleAfterDays: serviceOptions.staleAfterDays ?? 90,
    }),
  };
}

describe("service: classification", () => {
  it("1. exact inventory record reaches T1", async () => {
    const { matches } = service();
    const data = await matches.getMatches("req-1");

    assert.equal(data.tiers.matches.length, 1);
    assert.equal(data.tiers.matches[0].tier, "T1");
    assert.equal(data.tiers.matches[0].inventoryItemId, "inv-1");
    assert.equal(data.tiers.matches[0].rank, 1);
    assert.equal(data.ruleSetVersion, "MA-1.2");
  });

  it("2. a different base designation is rejected, not qualified", async () => {
    const { matches } = service({
      inventory: [inventoryRow({ id: "inv-2", designation: "6305-2RS" })],
    });
    const data = await matches.getMatches("req-1");

    assert.equal(data.tiers.matches.length, 0);
    assert.equal(data.tiers.pendingAcknowledgement.length, 0);
    assert.equal(data.tiers.rejected.length, 1);
    assert.equal(data.tiers.rejected[0].reason.code, "BASE_DESIGNATION_MISMATCH");
  });

  it("3. a seal mismatch waits for acknowledgement as T3", async () => {
    const { matches } = service({
      inventory: [inventoryRow({ id: "inv-3", designation: "6205-ZZ" })],
    });
    const data = await matches.getMatches("req-1");

    const candidate = data.tiers.pendingAcknowledgement[0];
    assert.equal(candidate.tier, "T3");
    assert.equal(candidate.rank, null);
    assert.equal(candidate.requiresAcknowledgement, true);
    assert.equal(
      candidate.differences.some((row) => row.attribute === "seal"),
      true,
    );
    assert.equal(data.tiers.matches.length, 0);
  });

  it("4. a clearance mismatch waits for acknowledgement as T3", async () => {
    const { matches } = service({
      inventory: [inventoryRow({ id: "inv-4", designation: "6205-2RS-C3" })],
    });
    const data = await matches.getMatches("req-1");

    const candidate = data.tiers.pendingAcknowledgement[0];
    assert.equal(candidate.tier, "T3");
    assert.equal(
      candidate.differences.some((row) => row.attribute === "clearance"),
      true,
    );
  });

  it("5. an unknown suffix stays at T4", async () => {
    const { matches } = service({
      inventory: [inventoryRow({ id: "inv-5", designation: "6205-2RS-QQ" })],
    });
    const data = await matches.getMatches("req-1");

    assert.equal(data.tiers.matches.length, 0);
    assert.equal(data.tiers.unverified.length, 1);
    assert.equal(data.tiers.unverified[0].tier, "T4");
    assert.equal(
      data.tiers.unverified[0].reason.code,
      "UNVERIFIED_UNKNOWN_SUFFIX",
    );
    assert.equal(data.tiers.unverified[0].rank, null);
  });

  it("6. missing required information stays at T4 and names the field", async () => {
    const { matches } = service({
      inventory: [inventoryRow({ id: "inv-6", widthMm: null })],
    });
    const data = await matches.getMatches("req-1");

    assert.equal(data.tiers.matches.length, 0);
    assert.equal(data.tiers.unverified.length, 1);
    assert.equal(data.tiers.unverified[0].reason.code, "UNVERIFIED_MISSING_ATTRIBUTES");
    assert.deepEqual(data.tiers.unverified[0].missing, ["Width (mm)"]);
  });

  it("7. a cross-reference candidate without evidence is rejected", async () => {
    const { matches } = service({
      inventory: [
        inventoryRow({
          id: "inv-7",
          designation: "MR205-2RS",
          boreMm: 25,
          outerDiameterMm: 52,
          widthMm: 15,
        }),
      ],
    });
    const data = await matches.getMatches("req-1");

    assert.equal(data.tiers.matches.length, 0);
    assert.equal(data.tiers.rejected.length, 1);
    assert.equal(data.tiers.rejected[0].reason.code, "BASE_DESIGNATION_MISMATCH");
    assert.equal(data.policy.crossReferenceEvidenceAvailable, false);
    assert.equal(
      [...data.tiers.matches, ...data.tiers.pendingAcknowledgement].some(
        (candidate) => candidate.tier === "T2",
      ),
      false,
    );
  });
});

describe("service: acknowledgement", () => {
  it("8. T3 without acknowledgement is unranked and hidden", async () => {
    const { matches } = service({
      inventory: [inventoryRow({ id: "inv-8", designation: "6205-ZZ" })],
    });
    const data = await matches.getMatches("req-1");

    assert.equal(data.tiers.matches.length, 0);
    assert.equal(data.tiers.pendingAcknowledgement[0].visibleInNormalResults, false);
    assert.equal(data.tiers.pendingAcknowledgement[0].acknowledgement, null);
  });

  it("9. T3 with explicit acknowledgement is ranked and audited", async () => {
    const { matches, audits } = service({
      inventory: [inventoryRow({ id: "inv-9", designation: "6205-ZZ" })],
    });
    const data = await matches.acknowledgeMatches("req-1", {
      note: "Accepted for line 4.",
      acknowledgedBy: "engineer@example.invalid",
      acknowledgedByUserId: "user-1",
    });

    const accepted = data.tiers.matches.find((candidate) => candidate.tier === "T3");
    assert.ok(accepted);
    assert.equal(accepted.rank, 1);
    assert.equal(accepted.acknowledgement?.acknowledgedBy, "engineer@example.invalid");
    assert.equal(accepted.acknowledgement?.acknowledgedAt, NOW.toISOString());
    assert.equal(data.tiers.pendingAcknowledgement.length, 0);

    assert.equal(audits.length, 1);
    assert.equal(audits[0].requestReference, "SR-TEST0001");
    assert.deepEqual(audits[0].tiers, ["inv-9"]);
    assert.equal(audits[0].note, "Accepted for line 4.");
    assert.equal(audits[0].acknowledgedBy, "engineer@example.invalid");
    assert.equal(audits[0].acknowledgedByUserId, "user-1");
  });

  it("9b. a stored acknowledgement keeps T3 accepted on a later read", async () => {
    const { matches } = service({
      inventory: [inventoryRow({ id: "inv-9b", designation: "6205-ZZ" })],
      storedAcknowledgement: {
        acknowledgedBy: "engineer@example.invalid",
        note: null,
        acknowledgedAt: new Date(NOW.getTime() - DAY),
      },
    });
    const data = await matches.getMatches("req-1");

    const accepted = data.tiers.matches.find((candidate) => candidate.tier === "T3");
    assert.ok(accepted, "the accepted T3 is ranked after a reload");
    assert.equal(accepted.rank, 1);
    assert.equal(accepted.acknowledgement?.acknowledgedBy, "engineer@example.invalid");
    assert.equal(data.tiers.pendingAcknowledgement.length, 0);
  });
});

describe("service: availability and freshness", () => {
  it("10. stale inventory is shown but not treated as confirmed", async () => {
    const { matches } = service({
      inventory: [
        inventoryRow({
          id: "inv-10",
          lastVerifiedAt: new Date(NOW.getTime() - 200 * DAY),
        }),
      ],
    });
    const data = await matches.getMatches("req-1");

    const candidate = data.tiers.matches[0];
    assert.equal(candidate.tier, "T1");
    assert.equal(candidate.freshness.stale, true);
    assert.equal(candidate.freshness.confirmedAvailability, false);
    assert.equal(candidate.freshness.ageDays, 200);
    assert.equal(data.counts.stale, 1);
  });

  it("11. a never-checked record is unconfirmed even when it is new", async () => {
    const { matches } = service({
      inventory: [inventoryRow({ id: "inv-11", lastVerifiedAt: null })],
    });
    const data = await matches.getMatches("req-1");

    assert.equal(data.tiers.matches[0].freshness.stale, true);
    assert.equal(data.tiers.matches[0].freshness.confirmedAvailability, false);
    assert.equal(data.tiers.matches[0].freshness.basis, "recorded quantity only");
  });

  it("12. fully reserved inventory is excluded and counted", async () => {
    const { matches } = service({
      inventory: [
        inventoryRow({
          id: "inv-12",
          confirmedQuantity: 3,
          reservedQuantity: 3,
        }),
      ],
    });
    const data = await matches.getMatches("req-1");

    assert.equal(data.tiers.matches.length, 0);
    assert.equal(data.tiers.rejected.length, 0);
    assert.equal(data.counts.eligibleInventory, 0);
    assert.equal(data.counts.excludedUnavailable, 1);
  });

  it("13. empty inventory gives empty tiers, not an error", async () => {
    const { matches } = service({ inventory: [] });
    const data = await matches.getMatches("req-1");

    assert.deepEqual(data.tiers.matches, []);
    assert.deepEqual(data.tiers.pendingAcknowledgement, []);
    assert.deepEqual(data.tiers.unverified, []);
    assert.deepEqual(data.tiers.rejected, []);
    assert.equal(data.counts.eligibleInventory, 0);
  });
});

describe("service: failures and privacy", () => {
  it("14. a missing request is a not-found error", async () => {
    const { matches } = service({ request: null });

    await assert.rejects(
      () => matches.getMatches("req-missing"),
      (error: unknown) => error instanceof MatchRequestNotFoundError,
    );
  });

  it("15. a stored designation that cannot be parsed is an input error", async () => {
    const { matches } = service({
      request: requestRow({ designation: "BRG-UNKNOWN" }),
    });

    await assert.rejects(
      () => matches.getMatches("req-1"),
      (error: unknown) => error instanceof MatchServiceInputError,
    );
  });

  it("16. a repository failure is not hidden", async () => {
    const boom = new Error("database is down");
    const { matches } = service({ failWith: boom });

    await assert.rejects(
      () => matches.getMatches("req-1"),
      (error: unknown) => error === boom,
    );
  });

  it("17. the response has no holder contact, coordinates or bin location", async () => {
    const { matches } = service();
    const data = await matches.getMatches("req-1");
    const text = JSON.stringify(data);

    for (const field of [
      "contactEmail",
      "contactName",
      "phone",
      "latitude",
      "longitude",
      "binLocation",
      "lastVerifiedBy",
    ]) {
      assert.equal(text.includes(field), false, `${field} must not be in the response`);
    }

    assert.deepEqual(Object.keys(data.tiers.matches[0].holder).sort(), [
      "area",
      "city",
      "code",
      "country",
      "id",
      "name",
    ]);
  });

  it("18. provenance keeps stated, convention and derived values apart", async () => {
    const { matches } = service({
      inventory: [inventoryRow({ id: "inv-18", boreMm: null })],
    });
    const data = await matches.getMatches("req-1");
    const candidate = data.tiers.matches[0];
    const byLabel = new Map(candidate.provenance.map((row) => [row.label, row]));

    assert.equal(byLabel.get("Bore (mm)")?.state, "derived");
    assert.equal(byLabel.get("Seal / shield")?.state, "stated");
    assert.equal(byLabel.get("Clearance")?.state, "convention");
    assert.equal(byLabel.get("Cage")?.state, "convention");
    assert.equal(byLabel.get("Width (mm)")?.state, "stated");
  });

  it("19. the stale limit option is applied", async () => {
    const { matches } = service(
      {
        inventory: [
          inventoryRow({
            id: "inv-19",
            lastVerifiedAt: new Date(NOW.getTime() - 30 * DAY),
          }),
        ],
      },
      { staleAfterDays: 7 },
    );
    const data = await matches.getMatches("req-1");

    assert.equal(data.tiers.matches[0].freshness.stale, true);
    assert.equal(data.policy.staleAfterDays, 7);
  });

  it("20. T1 is labelled as a stated-attribute match, not interchangeability", async () => {
    const { matches } = service();
    const data = await matches.getMatches("req-1");

    assert.equal(data.policy.t1IsNotInterchangeability, true);
    assert.equal(data.policy.t3RequiresAcknowledgement, true);
  });
});
