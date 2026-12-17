import { MatchingInputError, matchRequest } from "../matching/engine.ts";
import type {
  CrossReference,
  MatchCandidate,
  MatchResult,
} from "../matching/types.ts";
import {
  availableQuantity,
  toCandidateDto,
  toInventoryPart,
  toParsedDto,
  toRequestPart,
} from "./adapter.ts";
import type { CandidateDto, MatchesDto } from "./dto.ts";
import type {
  InventoryRow,
  MatchRepository,
  RequestRow,
  VerificationSummaryRow,
} from "./repository.ts";

/**
 * Request-to-match service.
 *
 * It reads a persisted request and eligible stock through a repository, passes
 * plain objects to the pure MA-1.2 engine, and returns API-ready data.
 *
 * The service never writes stock, never reserves a part and never creates
 * cross-reference evidence. The only write is an audit row for an engineer's
 * T3 acknowledgement.
 */

export const DEFAULT_STALE_AFTER_DAYS = 90;
export const DEFAULT_CANDIDATE_LIMIT = 200;

export class MatchRequestNotFoundError extends Error {
  requestId: string;

  constructor(requestId: string) {
    super(`No spare request exists with id ${requestId}.`);
    this.name = "MatchRequestNotFoundError";
    this.requestId = requestId;
  }
}

/** The stored request cannot be classified: its designation does not parse. */
export class MatchServiceInputError extends Error {
  issues: MatchResult["request"]["issues"];

  constructor(message: string, issues: MatchResult["request"]["issues"] = []) {
    super(message);
    this.name = "MatchServiceInputError";
    this.issues = issues;
  }
}

export type MatchServiceOptions = {
  /** A record older than this is stale. Default 90 days. */
  staleAfterDays?: number;
  /** Maximum stock records passed to the engine. Default 200. */
  candidateLimit?: number;
  /** Fixed clock for tests. */
  now?: () => Date;
  /**
   * Real cross-reference records. Empty by default: this repository holds no
   * evidence, so T2 is never produced from a guess.
   */
  crossReferences?: readonly CrossReference[];
};

export type MatchService = {
  getMatches(
    requestId: string,
    prefetched?: { request?: RequestRow },
  ): Promise<MatchesDto>;
  acknowledgeMatches(
    requestId: string,
    input: {
      note?: string;
      /** Email of the authenticated engineer who acknowledged T3. */
      acknowledgedBy: string;
      /** SpareAid User id of that engineer, for the audit actor. */
      acknowledgedByUserId?: string;
    },
  ): Promise<MatchesDto>;
};

function acknowledgeByRequest(
  acknowledgedBy: string,
  note: string | undefined,
  at: Date,
) {
  return {
    acknowledged: true as const,
    acknowledgedBy,
    acknowledgedAt: at.toISOString(),
    ...(note ? { note } : {}),
  };
}

export function createMatchService(
  repository: MatchRepository,
  options: MatchServiceOptions = {},
): MatchService {
  const staleAfterDays = options.staleAfterDays ?? DEFAULT_STALE_AFTER_DAYS;
  const candidateLimit = options.candidateLimit ?? DEFAULT_CANDIDATE_LIMIT;
  const crossReferences = options.crossReferences ?? [];
  const clock = options.now ?? (() => new Date());

  async function run(
    requestId: string,
    acknowledgement: ReturnType<typeof acknowledgeByRequest> | null,
    prefetchedRequest?: RequestRow | null,
  ): Promise<MatchesDto> {
    const now = clock();
    const request =
      prefetchedRequest !== undefined
        ? prefetchedRequest
        : await repository.findRequest(requestId);
    if (!request) throw new MatchRequestNotFoundError(requestId);

    const [rows, inactiveCount, verificationRows] = await Promise.all([
      repository.listInventoryForMatching(candidateLimit, request),
      repository.countInactiveHolderInventory(),
      repository.listVerificationsForRequest
        ? repository.listVerificationsForRequest(requestId)
        : Promise.resolve([]),
    ]);
    // The repository lists newest first, so the first entry per item is latest.
    const latestVerificationByItem = new Map<string, VerificationSummaryRow>();
    for (const verification of verificationRows) {
      if (
        verification.inventoryItemId &&
        !latestVerificationByItem.has(verification.inventoryItemId)
      ) {
        latestVerificationByItem.set(verification.inventoryItemId, verification);
      }
    }

    const eligible: InventoryRow[] = [];
    let excludedUnavailable = 0;

    for (const row of rows) {
      if (!row.holder.active) continue;
      if (row.designation.trim().length === 0) {
        excludedUnavailable += 1;
        continue;
      }
      if (availableQuantity(row) <= 0) {
        excludedUnavailable += 1;
        continue;
      }
      eligible.push(row);
    }

    const candidates = eligible.slice(0, candidateLimit);
    const warnings: string[] = [];

    let result: MatchResult;
    try {
      result = matchRequest(
        toRequestPart(request),
        candidates.map(toInventoryPart),
        {
          crossReferences,
          engineerAcknowledgement: acknowledgement,
        },
      );
    } catch (error) {
      if (error instanceof MatchingInputError) {
        throw new MatchServiceInputError(
          `The stored request "${request.reference}" cannot be classified. ${error.message}`,
          error.issues,
        );
      }
      throw error;
    }

    const rowsById = new Map(candidates.map((row) => [row.id, row]));
    const toDtos = (list: readonly MatchCandidate[]): CandidateDto[] =>
      list.flatMap((candidate) => {
        const row = candidate.id ? rowsById.get(candidate.id) : undefined;
        if (!row) return [];
        return [
          toCandidateDto(
            candidate,
            row,
            now,
            staleAfterDays,
            latestVerificationByItem.get(row.id) ?? null,
          ),
        ];
      });

    const tiers = {
      matches: toDtos(result.matches),
      pendingAcknowledgement: toDtos(result.pendingAcknowledgement),
      unverified: toDtos(result.unverified),
      rejected: toDtos(result.rejected),
    };

    const all = [
      ...tiers.matches,
      ...tiers.pendingAcknowledgement,
      ...tiers.unverified,
      ...tiers.rejected,
    ];

    if (result.warnings.length > 0) warnings.push(...result.warnings);

    return {
      request: {
        id: request.id,
        reference: request.reference,
        designation: request.designation,
        manufacturer: request.manufacturer,
        quantity: request.quantity,
        urgency: request.urgency,
        status: request.status,
        machineLine: request.machineLine,
        neededBy: request.neededBy ? request.neededBy.toISOString() : null,
        createdAt: request.createdAt.toISOString(),
        dimensions: {
          boreMm: request.boreMm,
          outerDiameterMm: request.outerDiameterMm,
          widthMm: request.widthMm,
        },
        parsed: toParsedDto(result.request),
      },
      ruleSetVersion: result.ruleSetVersion,
      tiers,
      counts: {
        eligibleInventory: eligible.length,
        matches: tiers.matches.length,
        pendingAcknowledgement: tiers.pendingAcknowledgement.length,
        unverified: tiers.unverified.length,
        rejected: tiers.rejected.length,
        stale: all.filter((candidate) => candidate.freshness.stale).length,
        excludedUnavailable,
        excludedInactiveHolder: inactiveCount,
      },
      policy: {
        staleAfterDays,
        t3RequiresAcknowledgement: true,
        crossReferenceEvidenceAvailable: crossReferences.length > 0,
        t1IsNotInterchangeability: true,
      },
      warnings,
    };
  }

  return {
    async getMatches(
      requestId: string,
      prefetched?: { request?: RequestRow },
    ) {
      const [stored, request] = await Promise.all([
        repository.findAcknowledgement(requestId),
        prefetched?.request
          ? Promise.resolve(prefetched.request)
          : repository.findRequest(requestId),
      ]);
      if (!request) throw new MatchRequestNotFoundError(requestId);
      return run(
        requestId,
        stored
          ? {
              acknowledged: true as const,
              acknowledgedBy: stored.acknowledgedBy,
              acknowledgedAt: stored.acknowledgedAt.toISOString(),
              ...(stored.note ? { note: stored.note } : {}),
            }
          : null,
        request,
      );
    },

    async acknowledgeMatches(
      requestId: string,
      input: {
        note?: string;
        acknowledgedBy: string;
        acknowledgedByUserId?: string;
      },
    ) {
      if (!input.acknowledgedBy || input.acknowledgedBy.trim().length === 0) {
        throw new Error("acknowledgeMatches needs the authenticated engineer's email.");
      }
      const request = await repository.findRequest(requestId);
      if (!request) throw new MatchRequestNotFoundError(requestId);

      const at = clock();
      const acknowledgement = acknowledgeByRequest(
        input.acknowledgedBy,
        input.note,
        at,
      );
      const dto = await run(requestId, acknowledgement, request);

      const acknowledged = dto.tiers.matches.filter(
        (candidate) => candidate.tier === "T3",
      );

      await repository.recordAcknowledgement({
        requestId: request.id,
        requestReference: request.reference,
        acknowledgedBy: acknowledgement.acknowledgedBy,
        acknowledgedByUserId: input.acknowledgedByUserId ?? null,
        note: input.note ?? null,
        candidateCount: acknowledged.length,
        tiers: acknowledged.map((candidate) => candidate.inventoryItemId),
      });

      return dto;
    },
  };
}
