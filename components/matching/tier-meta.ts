export type TierCode = "T1" | "T2" | "T3" | "T4";

export const tierOrder: TierCode[] = ["T1", "T2", "T3", "T4"];

/**
 * Tier labels for the matches page.
 *
 * T1 means the stated attributes agree. It is not a physical
 * interchangeability check and the UI must not imply one.
 */
export const tierMeta: Record<
  TierCode,
  { code: TierCode; label: string; short: string; rule: string; ranked: string }
> = {
  T1: {
    code: "T1",
    label: "Exact designation match",
    short: "Exact",
    rule: "Same designation. Every required attribute is known and equal.",
    ranked: "Ranked",
  },
  T2: {
    code: "T2",
    label: "Source-backed cross-reference",
    short: "Cross-ref",
    rule: "A recorded cross-reference links the two designations.",
    ranked: "Ranked",
  },
  T3: {
    code: "T3",
    label: "Qualified alternative",
    short: "Qualified",
    rule: "Same base. Listed differences need an engineer's acknowledgement.",
    ranked: "Approval",
  },
  T4: {
    code: "T4",
    label: "Unverified",
    short: "Unverified",
    rule: "Missing or unclear data. Never ranked and never a recommendation.",
    ranked: "Not ranked",
  },
};
