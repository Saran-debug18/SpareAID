import type { CrossReference } from "../matching/types.ts";

/**
 * Data that the matching service needs from storage.
 *
 * The repository interface keeps Prisma out of the service and the engine. A
 * test can pass an in-memory implementation, and the API passes the Prisma
 * implementation from `prisma-repository.ts`.
 *
 * Every row here is already limited to fields that a client may see. Holder
 * contact details, coordinates and bin locations are not part of this shape.
 */

export type RequestRow = {
  id: string;
  reference: string;
  designation: string;
  normalizedDesignation: string;
  manufacturer: string | null;
  boreMm: number | null;
  outerDiameterMm: number | null;
  widthMm: number | null;
  quantity: number;
  urgency: string;
  status: string;
  machineLine: string | null;
  neededBy: Date | null;
  createdAt: Date;
  requester: { email: string };
};

export type InventoryRow = {
  id: string;
  holderId: string;
  designation: string;
  normalizedDesignation: string;
  manufacturer: string | null;
  boreMm: number | null;
  outerDiameterMm: number | null;
  widthMm: number | null;
  condition: string;
  recordedQuantity: number;
  confirmedQuantity: number;
  physicallyVerifiedQuantity?: number | null;
  reservedQuantity: number;
  recordedAt: Date;
  lastVerifiedAt: Date | null;
  updatedAt: Date;
  holder: {
    id: string;
    code: string;
    name: string;
    area: string | null;
    city: string | null;
    country: string | null;
    active: boolean;
  };
};

export type VerificationSummaryRow = {
  id: string;
  reference: string;
  holderId: string;
  inventoryItemId: string | null;
  status: string;
  requestedQuantity: number;
  confirmedDesignation: string | null;
  confirmedQuantity: number | null;
  confirmedCondition: string | null;
  responseNote: string | null;
  responseSource: string | null;
  requestedAt: Date;
  respondedAt: Date | null;
  expiresAt: Date;
  notificationStatus: string;
  notificationAttempts: number;
};

export type StoredAcknowledgement = {
  acknowledgedBy: string;
  note: string | null;
  acknowledgedAt: Date;
};

export type AcknowledgementRecord = {
  requestId: string;
  requestReference: string;
  acknowledgedBy: string;
  /** SpareAid User id of the authenticated engineer. */
  acknowledgedByUserId?: string | null;
  note: string | null;
  candidateCount: number;
  tiers: string[];
};

export interface MatchRepository {
  findRequest(id: string): Promise<RequestRow | null>;
  /**
   * Inventory of active holders. The service decides availability, because
   * `confirmedQuantity - reservedQuantity` is not a column.
   */
  listInventoryForMatching(limit: number, request?: RequestRow): Promise<InventoryRow[]>;
  /** Count of inventory rows whose holder is inactive. */
  countInactiveHolderInventory(): Promise<number>;
  /** Append an audit row for an engineer's acknowledgement. */
  recordAcknowledgement(record: AcknowledgementRecord): Promise<void>;
  /**
   * The latest recorded acknowledgement for a request, if one exists. A read
   * uses it so an accepted T3 stays accepted after a reload.
   */
  findAcknowledgement(requestId: string): Promise<StoredAcknowledgement | null>;
  /**
   * Verification requests for this request. Optional so older in-memory test
   * repositories keep working; the Prisma repository provides it.
   */
  listVerificationsForRequest?(
    requestId: string,
  ): Promise<VerificationSummaryRow[]>;
}

/** Evidence hook. Empty by default: this repository holds no cross-reference records. */
export type CrossReferenceSource = () => Promise<readonly CrossReference[]>;
