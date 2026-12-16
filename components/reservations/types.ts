export type ReservationStatus =
  | "ACTIVE"
  | "COMPLETED"
  | "EXPIRED"
  | "CANCELLED"
  | "RELEASED";

export type ReservationRecord = {
  id: string;
  reference: string;
  status: ReservationStatus;
  quantity: number;
  holdMinutes: number;
  matchTier: string | null;
  t3Acknowledged: boolean;
  physicallyVerifiedAtReservation: boolean;
  stockVerificationBasis: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  completedAt: string | null;
  cancelledAt: string | null;
  expiredAt: string | null;
  releasedAt: string | null;
  remainingSeconds: number;
  expired: boolean;
  request: {
    id: string;
    reference: string;
    designation: string;
    manufacturer: string | null;
    quantity: number;
    urgency: string;
    status: string;
    machineLine: string | null;
  };
  engineer: {
    id: string;
    name: string;
    email?: string;
  };
  holder: {
    id: string;
    code: string;
    name: string;
    area: string | null;
    city: string | null;
    country: string | null;
    active: boolean;
  };
  inventoryItem: {
    id: string;
    designation: string;
    manufacturer: string;
    condition: string;
    boreMm: number | null;
    outerDiameterMm: number | null;
    widthMm: number | null;
    reportedQuantity: number;
    confirmedQuantity: number;
    physicallyVerifiedQuantity: number | null;
    reservedQuantity: number;
    remainingReservableQuantity: number;
    physicallyVerified: boolean;
    lastVerifiedAt: string | null;
  };
  verification: {
    id: string;
    reference: string;
    status: string;
    respondedAt: string | null;
  } | null;
};

export function reservationStatusLabel(status: ReservationStatus): string {
  switch (status) {
    case "ACTIVE":
      return "Active hold";
    case "COMPLETED":
      return "Completed";
    case "EXPIRED":
      return "Expired";
    case "CANCELLED":
      return "Cancelled";
    case "RELEASED":
      return "Released";
    default:
      return status;
  }
}

export function formatCountdown(expiresAtIso: string, nowMs: number): string {
  const diffMs = Math.max(0, new Date(expiresAtIso).getTime() - nowMs);
  const totalSec = Math.ceil(diffMs / 1000);
  if (totalSec <= 0) return "00:00";
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hrs > 0 ? `${String(hrs).padStart(2, "0")}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function shortTimestamp(iso: string | null): string {
  if (!iso) return "—";
  return `${new Date(iso).toISOString().slice(0, 16).replace("T", " ")}Z`;
}
