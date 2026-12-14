/**
 * SpareAid demo data.
 *
 * Everything in this file is illustrative mock data for a frontend milestone.
 * There is no database, no live inventory and no parsed supplier document.
 */

export type Tier = "T1" | "T2" | "T3" | "T4";

export type AttributeResult = "match" | "differs" | "fail";

export type MatchAttribute = {
  label: string;
  requested: string;
  candidate: string;
  result: AttributeResult;
};

export type Condition = "New" | "Used" | "Refurbished";

export type MatchRecord = {
  id: string;
  tier: Tier;
  designation: string;
  manufacturer: string;
  holder: string;
  holderId: string;
  area: string;
  distanceKm: number;
  travelMinutes: number;
  quantity: number;
  condition: Condition;
  updatedAt: string;
  evidence: { title: string; detail: string } | null;
  attributes: MatchAttribute[];
  verdict: string;
  note: string;
};

export type RejectedCandidate = {
  id: string;
  designation: string;
  manufacturer: string;
  holder: string;
  quantity: number;
  distanceKm: number;
  updatedAt: string;
  failedOn: string;
  attributes: MatchAttribute[];
};

export type MatchSet = {
  requestId: string;
  designation: string;
  manufacturer: string;
  quantity: number;
  requestedAt: string;
  ruleSet: string;
  matches: MatchRecord[];
  rejected: RejectedCandidate[];
};

export const tierMeta: Record<
  Tier,
  { code: string; label: string; short: string; rule: string }
> = {
  T1: {
    code: "T1",
    label: "Exact designation match",
    short: "Exact",
    rule: "Normalized designation is identical.",
  },
  T2: {
    code: "T2",
    label: "Source-backed cross-reference",
    short: "Cross-ref",
    rule: "A published equivalence with an explicit source.",
  },
  T3: {
    code: "T3",
    label: "Qualified alternative",
    short: "Qualified",
    rule: "Fits the envelope. Attribute differences need approval.",
  },
  T4: {
    code: "T4",
    label: "Unverified",
    short: "Unverified",
    rule: "No traceable source. Shown for investigation only.",
  },
};

/** ------------------------------------------------------------------ */
/** Requests                                                            */
/** ------------------------------------------------------------------ */

export type RequestStatus = "sourcing" | "verifying" | "reserved" | "closed";
export type VerificationSummary =
  | "confirmed"
  | "pending"
  | "mixed"
  | "clarification"
  | "none";

export type RequestRecord = {
  id: string;
  designation: string;
  manufacturer: string | null;
  quantity: number;
  urgency: "Line stopped" | "Planned maintenance" | "Stock top-up";
  line: string;
  status: RequestStatus;
  tier: Tier | null;
  verification: VerificationSummary;
  holderCount: number;
  updatedAt: string;
  matchSet: boolean;
};

export const demoRequests: RequestRecord[] = [
  {
    id: "SR-2418",
    designation: "6205-2RS",
    manufacturer: null,
    quantity: 4,
    urgency: "Line stopped",
    line: "Line 4 · Packing",
    status: "verifying",
    tier: "T1",
    verification: "confirmed",
    holderCount: 3,
    updatedAt: "13 Dec · 09:42",
    matchSet: true,
  },
  {
    id: "SR-2417",
    designation: "NU 206 ECP",
    manufacturer: null,
    quantity: 2,
    urgency: "Planned maintenance",
    line: "Line 2 · Extruder",
    status: "sourcing",
    tier: "T2",
    verification: "pending",
    holderCount: 2,
    updatedAt: "13 Dec · 08:15",
    matchSet: false,
  },
  {
    id: "SR-2416",
    designation: "32008 X",
    manufacturer: null,
    quantity: 6,
    urgency: "Planned maintenance",
    line: "Line 1 · Gearbox",
    status: "verifying",
    tier: "T3",
    verification: "clarification",
    holderCount: 3,
    updatedAt: "13 Dec · 07:58",
    matchSet: false,
  },
  {
    id: "SR-2415",
    designation: "SPB-1250-8M",
    manufacturer: null,
    quantity: 3,
    urgency: "Line stopped",
    line: "Line 3 · Drive",
    status: "sourcing",
    tier: null,
    verification: "none",
    holderCount: 0,
    updatedAt: "12 Dec · 18:04",
    matchSet: false,
  },
  {
    id: "SR-2414",
    designation: "6308-2Z",
    manufacturer: "Nordwerk",
    quantity: 2,
    urgency: "Planned maintenance",
    line: "Line 5 · Conveyor",
    status: "reserved",
    tier: "T1",
    verification: "confirmed",
    holderCount: 1,
    updatedAt: "12 Dec · 15:20",
    matchSet: false,
  },
  {
    id: "SR-2413",
    designation: "22210 E",
    manufacturer: null,
    quantity: 1,
    urgency: "Stock top-up",
    line: "Stores",
    status: "closed",
    tier: "T4",
    verification: "mixed",
    holderCount: 2,
    updatedAt: "11 Dec · 11:12",
    matchSet: false,
  },
];

export const demoMetrics = [
  {
    label: "Active requests",
    value: "04",
    meta: "02 lines stopped",
    trend: "1 new today",
    tone: "accent" as const,
  },
  {
    label: "Confirmed holders",
    value: "08",
    meta: "Physical check complete",
    trend: "3 today",
    tone: "plain" as const,
  },
  {
    label: "Pending verifications",
    value: "03",
    meta: "Awaiting holder reply",
    trend: "Oldest 46 min",
    tone: "plain" as const,
  },
  {
    label: "Active reservations",
    value: "02",
    meta: "Holds expire in < 4 h",
    trend: "1 expires soon",
    tone: "plain" as const,
  },
];

/** ------------------------------------------------------------------ */
/** Matching                                                            */
/** ------------------------------------------------------------------ */

const bearingAttributes = (
  overrides: Partial<Record<string, { candidate: string; result: AttributeResult }>> = {},
): MatchAttribute[] => {
  const base: MatchAttribute[] = [
    { label: "Bore", requested: "25 mm", candidate: "25 mm", result: "match" },
    {
      label: "Outer diameter",
      requested: "52 mm",
      candidate: "52 mm",
      result: "match",
    },
    { label: "Width", requested: "15 mm", candidate: "15 mm", result: "match" },
    {
      label: "Sealing",
      requested: "2RS contact seal",
      candidate: "2RS contact seal",
      result: "match",
    },
    { label: "Radial clearance", requested: "CN", candidate: "CN", result: "match" },
    { label: "Cage", requested: "Steel", candidate: "Steel", result: "match" },
  ];

  return base.map((attribute) => {
    const override = overrides[attribute.label];
    return override ? { ...attribute, ...override } : attribute;
  });
};

export const matchSets: Record<string, MatchSet> = {
  "SR-2418": {
    requestId: "SR-2418",
    designation: "6205-2RS",
    manufacturer: "Any",
    quantity: 4,
    requestedAt: "13 Dec · 09:21",
    ruleSet: "R-04 · envelope, duty, interface, traceability",
    matches: [
      {
        id: "M-8801",
        tier: "T1",
        designation: "6205-2RS",
        manufacturer: "Nordwerk",
        holder: "Holder DE-0722",
        holderId: "DE-0722",
        area: "North industrial estate",
        distanceKm: 12,
        travelMinutes: 45,
        quantity: 5,
        condition: "New",
        updatedAt: "12 Dec · 16:20",
        evidence: {
          title: "Requested part",
          detail: "Designation normalized from the request. No external source used.",
        },
        attributes: bearingAttributes(),
        verdict: "Exact designation and envelope match.",
        note: "Sealed both sides. Unopened box confirmed by the holder 11 min after the check request.",
      },
      {
        id: "M-8802",
        tier: "T1",
        designation: "6205-2RS",
        manufacturer: "Kestrel Bearings",
        holder: "Holder DE-0311",
        holderId: "DE-0311",
        area: "River dock stores",
        distanceKm: 24,
        travelMinutes: 68,
        quantity: 3,
        condition: "New",
        updatedAt: "11 Dec · 10:04",
        evidence: {
          title: "Requested part",
          detail: "Designation normalized from the request. No external source used.",
        },
        attributes: bearingAttributes(),
        verdict: "Exact designation match. Quantity below request.",
        note: "Only 3 pcs on the shelf. The request needs 4. Combine with a second holder or accept a short supply.",
      },
      {
        id: "M-8803",
        tier: "T2",
        designation: "MR-205-2RS",
        manufacturer: "Meridian Bearing Co.",
        holder: "Holder DE-0288",
        holderId: "DE-0288",
        area: "West workshops",
        distanceKm: 31,
        travelMinutes: 82,
        quantity: 8,
        condition: "New",
        updatedAt: "13 Dec · 07:05",
        evidence: {
          title: "Cross-reference table XR-114, p. 22",
          detail: "Illustrative demo document. Not a real manufacturer publication.",
        },
        attributes: bearingAttributes(),
        verdict: "Cross-reference matches every checked attribute.",
        note: "Equivalence is taken from a cited table, not from name similarity. Verify the marking on the part.",
      },
      {
        id: "M-8804",
        tier: "T3",
        designation: "6205-2RS · C3",
        manufacturer: "Nordwerk",
        holder: "Holder DE-0195",
        holderId: "DE-0195",
        area: "South estate",
        distanceKm: 18,
        travelMinutes: 51,
        quantity: 6,
        condition: "New",
        updatedAt: "12 Dec · 09:10",
        evidence: {
          title: "Manufacturer datasheet",
          detail: "Illustrative demo datasheet extract for the C3 clearance class.",
        },
        attributes: bearingAttributes({
          "Radial clearance": { candidate: "C3", result: "differs" },
        }),
        verdict: "Envelope fits. Clearance is looser than requested.",
        note: "C3 has more internal clearance than CN. Acceptable for some duty, but an engineer must approve the change.",
      },
      {
        id: "M-8805",
        tier: "T4",
        designation: "6205 2RS",
        manufacturer: "Not stated",
        holder: "Holder DE-0551",
        holderId: "DE-0551",
        area: "Unknown warehouse",
        distanceKm: 44,
        travelMinutes: 96,
        quantity: 10,
        condition: "Used",
        updatedAt: "02 Sep · 12:30",
        evidence: null,
        attributes: bearingAttributes({
          Sealing: { candidate: "Not stated", result: "differs" },
          Cage: { candidate: "Not stated", result: "differs" },
        }),
        verdict: "Listing text only. No source, no marking record.",
        note: "The holder wrote the designation by hand. The record is 102 days old. It is not a recommendation.",
      },
    ],
    rejected: [
      {
        id: "R-4410",
        designation: "6206-2RS",
        manufacturer: "Kestrel Bearings",
        holder: "Holder DE-0088",
        quantity: 7,
        distanceKm: 15,
        updatedAt: "12 Dec · 14:02",
        failedOn: "Bore and outer diameter differ. Different bearing size series.",
        attributes: [
          { label: "Bore", requested: "25 mm", candidate: "30 mm", result: "fail" },
          {
            label: "Outer diameter",
            requested: "52 mm",
            candidate: "62 mm",
            result: "fail",
          },
          { label: "Width", requested: "15 mm", candidate: "16 mm", result: "fail" },
          {
            label: "Sealing",
            requested: "2RS contact seal",
            candidate: "2RS contact seal",
            result: "match",
          },
        ],
      },
    ],
  },
};

/** ------------------------------------------------------------------ */
/** Verification                                                        */
/** ------------------------------------------------------------------ */

export type VerificationState =
  | "pending"
  | "confirmed"
  | "unavailable"
  | "needs-clarification"
  | "rejected"
  | "timed-out";

export type ResponseSource = "demo" | "telegram";

export type VerificationMessage = {
  from: "request" | "holder" | "engineer" | "system";
  at: string;
  text: string;
  fields?: { label: string; value: string }[];
};

export type VerificationRecord = {
  id: string;
  requestId: string;
  designation: string;
  requestedQty: number;
  holder: string;
  holderId: string;
  distanceKm: number;
  confirmedDesignation: string | null;
  confirmedQty: number | null;
  condition: Condition | null;
  state: VerificationState;
  timestamp: string;
  source: ResponseSource;
  note: string;
  messages: VerificationMessage[];
};

export const verificationStateLabel: Record<VerificationState, string> = {
  pending: "Pending",
  confirmed: "Holder confirmed",
  unavailable: "Unavailable",
  "needs-clarification": "Needs clarification",
  rejected: "Rejected — designation mismatch",
  "timed-out": "Timed out",
};

export const verificationStateTone: Record<
  VerificationState,
  "positive" | "pending" | "negative" | "neutral" | "muted"
> = {
  pending: "pending",
  confirmed: "positive",
  unavailable: "neutral",
  "needs-clarification": "neutral",
  rejected: "negative",
  "timed-out": "muted",
};

export const demoVerifications: VerificationRecord[] = [
  {
    id: "V-0912",
    requestId: "SR-2417",
    designation: "NU 206 ECP",
    requestedQty: 2,
    holder: "Holder DE-0311",
    holderId: "DE-0311",
    distanceKm: 24,
    confirmedDesignation: null,
    confirmedQty: null,
    condition: null,
    state: "pending",
    timestamp: "13 Dec · 09:10",
    source: "demo",
    note: "Check request delivered. No reply yet. Reminder scheduled after 45 min.",
    messages: [
      {
        from: "system",
        at: "09:10",
        text: "Check request created for request SR-2417. Demo channel, no message leaves this device.",
      },
      {
        from: "request",
        at: "09:10",
        text: "Physical stock check please. Read the marking on the part.",
        fields: [
          { label: "Designation", value: "NU 206 ECP" },
          { label: "Quantity", value: "2 pcs" },
          { label: "Needed", value: "Today" },
        ],
      },
    ],
  },
  {
    id: "V-0911",
    requestId: "SR-2418",
    designation: "6205-2RS",
    requestedQty: 4,
    holder: "Holder DE-0722",
    holderId: "DE-0722",
    distanceKm: 12,
    confirmedDesignation: "6205-2RS",
    confirmedQty: 5,
    condition: "New",
    state: "confirmed",
    timestamp: "13 Dec · 09:32",
    source: "demo",
    note: "Answers match the request. Photos are not part of this demo.",
    messages: [
      {
        from: "system",
        at: "09:21",
        text: "Check request created. Demo channel, no message leaves this device.",
      },
      {
        from: "request",
        at: "09:21",
        text: "Physical stock check please. Read the marking on the part.",
        fields: [
          { label: "Designation", value: "6205-2RS" },
          { label: "Quantity", value: "4 pcs" },
          { label: "Needed", value: "As soon as possible" },
        ],
      },
      {
        from: "holder",
        at: "09:31",
        text: "Checked the shelf. One sealed box open, the rest closed.",
        fields: [
          { label: "Marking", value: "6205-2RS" },
          { label: "Available", value: "5 pcs" },
          { label: "Condition", value: "New · unopened box" },
          { label: "Sealing", value: "2RS both sides" },
        ],
      },
      {
        from: "system",
        at: "09:32",
        text: "Answer logged in 11 min. Quantity is above the requested 4 pcs.",
      },
    ],
  },
  {
    id: "V-0910",
    requestId: "SR-2416",
    designation: "32008 X",
    requestedQty: 6,
    holder: "Holder DE-0088",
    holderId: "DE-0088",
    distanceKm: 15,
    confirmedDesignation: "32009 X",
    confirmedQty: 6,
    condition: "New",
    state: "rejected",
    timestamp: "13 Dec · 08:58",
    source: "demo",
    note: "Confirmed designation has a different bore. The holder read a different box.",
    messages: [
      {
        from: "system",
        at: "08:44",
        text: "Check request created. Demo channel, no message leaves this device.",
      },
      {
        from: "request",
        at: "08:44",
        text: "Physical stock check please. Read the marking on the part.",
        fields: [
          { label: "Designation", value: "32008 X" },
          { label: "Quantity", value: "6 pcs" },
        ],
      },
      {
        from: "holder",
        at: "08:58",
        text: "Found the box, but the label says 32009 X.",
        fields: [
          { label: "Marking", value: "32009 X" },
          { label: "Available", value: "6 pcs" },
          { label: "Condition", value: "New" },
        ],
      },
      {
        from: "system",
        at: "08:58",
        text: "Designation mismatch. 32009 X does not meet the requested 32008 X envelope.",
      },
    ],
  },
  {
    id: "V-0909",
    requestId: "SR-2415",
    designation: "SPB-1250-8M",
    requestedQty: 3,
    holder: "Holder DE-0510",
    holderId: "DE-0510",
    distanceKm: 38,
    confirmedDesignation: "SPB-1250-8M",
    confirmedQty: 0,
    condition: null,
    state: "unavailable",
    timestamp: "13 Dec · 08:41",
    source: "demo",
    note: "Inventory record is 61 days old. Shelf is empty.",
    messages: [
      {
        from: "system",
        at: "08:20",
        text: "Check request created. Demo channel, no message leaves this device.",
      },
      {
        from: "request",
        at: "08:20",
        text: "Physical stock check please. Read the marking on the part.",
        fields: [{ label: "Designation", value: "SPB-1250-8M" }],
      },
      {
        from: "holder",
        at: "08:41",
        text: "Shelf position is empty. The record was not updated after the last issue.",
        fields: [
          { label: "Marking", value: "SPB-1250-8M" },
          { label: "Available", value: "0 pcs" },
        ],
      },
    ],
  },
  {
    id: "V-0908",
    requestId: "SR-2416",
    designation: "32008 X",
    requestedQty: 6,
    holder: "Holder DE-0433",
    holderId: "DE-0433",
    distanceKm: 9,
    confirmedDesignation: "32008",
    confirmedQty: 6,
    condition: "Refurbished",
    state: "needs-clarification",
    timestamp: "13 Dec · 08:22",
    source: "demo",
    note: "Suffix X is missing from the answer. Condition is refurbished, not new.",
    messages: [
      {
        from: "request",
        at: "08:05",
        text: "Physical stock check please. Read the marking on the part.",
        fields: [
          { label: "Designation", value: "32008 X" },
          { label: "Quantity", value: "6 pcs" },
        ],
      },
      {
        from: "holder",
        at: "08:22",
        text: "Box says 32008. They are cleaned and repacked.",
        fields: [
          { label: "Marking", value: "32008" },
          { label: "Available", value: "6 pcs" },
          { label: "Condition", value: "Refurbished" },
        ],
      },
      {
        from: "system",
        at: "08:22",
        text: "Suffix is not confirmed. Condition differs from a new part. Clarification needed.",
      },
    ],
  },
  {
    id: "V-0907",
    requestId: "SR-2413",
    designation: "22210 E",
    requestedQty: 1,
    holder: "Holder DE-0277",
    holderId: "DE-0277",
    distanceKm: 57,
    confirmedDesignation: null,
    confirmedQty: null,
    condition: null,
    state: "timed-out",
    timestamp: "11 Dec · 07:15",
    source: "demo",
    note: "No reply in the 48 h window. Holder was removed from the check list.",
    messages: [
      {
        from: "system",
        at: "07:15",
        text: "Check request created. Demo channel, no message leaves this device.",
      },
      {
        from: "request",
        at: "07:15",
        text: "Physical stock check please. Read the marking on the part.",
        fields: [{ label: "Designation", value: "22210 E" }],
      },
      {
        from: "system",
        at: "48 h",
        text: "Window closed with no answer. Record marked as timed out.",
      },
    ],
  },
];

/** ------------------------------------------------------------------ */
/** Inventory                                                           */
/** ------------------------------------------------------------------ */

export type InventoryRecord = {
  id: string;
  designation: string;
  manufacturer: string;
  quantity: number;
  reserved: number;
  updatedAt: string;
  bin: string;
  condition: Condition;
  stale: boolean;
  checkReason: string | null;
};

export const demoInventory: InventoryRecord[] = [
  {
    id: "INV-1042",
    designation: "6205-2RS",
    manufacturer: "Nordwerk",
    quantity: 5,
    reserved: 2,
    updatedAt: "12 Dec · 16:20",
    bin: "A-03-02",
    condition: "New",
    stale: false,
    checkReason: null,
  },
  {
    id: "INV-1039",
    designation: "6308-2Z",
    manufacturer: "Kestrel Bearings",
    quantity: 12,
    reserved: 2,
    updatedAt: "13 Dec · 08:02",
    bin: "A-04-01",
    condition: "New",
    stale: false,
    checkReason: null,
  },
  {
    id: "INV-1036",
    designation: "32008 X",
    manufacturer: "Meridian Bearing Co.",
    quantity: 6,
    reserved: 0,
    updatedAt: "05 Sep · 11:45",
    bin: "B-01-04",
    condition: "Refurbished",
    stale: true,
    checkReason: "102 days without a check",
  },
  {
    id: "INV-1031",
    designation: "SPB-1250-8M",
    manufacturer: "Vantage Belting",
    quantity: 0,
    reserved: 0,
    updatedAt: "12 Oct · 09:15",
    bin: "C-02-03",
    condition: "New",
    stale: true,
    checkReason: "Recorded quantity is zero",
  },
  {
    id: "INV-1027",
    designation: "NU 206 ECP",
    manufacturer: "Nordwerk",
    quantity: 4,
    reserved: 1,
    updatedAt: "11 Dec · 14:33",
    bin: "A-06-02",
    condition: "New",
    stale: false,
    checkReason: null,
  },
  {
    id: "INV-1024",
    designation: "22210 E",
    manufacturer: "Kestrel Bearings",
    quantity: 2,
    reserved: 0,
    updatedAt: "28 Aug · 10:10",
    bin: "B-03-01",
    condition: "Used",
    stale: true,
    checkReason: "Stored outside the sealed store",
  },
  {
    id: "INV-1020",
    designation: "6206-2RS",
    manufacturer: "Kestrel Bearings",
    quantity: 7,
    reserved: 0,
    updatedAt: "12 Dec · 14:02",
    bin: "A-03-05",
    condition: "New",
    stale: false,
    checkReason: null,
  },
];

export const inventorySnapshot = {
  totalRecords: 42,
  needsCheck: 6,
  updatedToday: 9,
  staleValueShare: "14%",
  recent: demoInventory.slice(0, 3),
};

/** ------------------------------------------------------------------ */
/** Reservations                                                        */
/** ------------------------------------------------------------------ */

export type ReservationStatus = "active" | "completed" | "expired" | "released";

export type Reservation = {
  id: string;
  requestId: string;
  designation: string;
  holder: string;
  quantity: number;
  status: ReservationStatus;
  createdAt: string;
  expiresAt: string;
  minutesLeft: number;
  holdMinutes: number;
};

export const demoReservations: Reservation[] = [
  {
    id: "RSV-0451",
    requestId: "SR-2418",
    designation: "6205-2RS",
    holder: "Holder DE-0722",
    quantity: 4,
    status: "active",
    createdAt: "13 Dec · 09:48",
    expiresAt: "13 Dec · 13:48",
    minutesLeft: 96,
    holdMinutes: 240,
  },
  {
    id: "RSV-0450",
    requestId: "SR-2414",
    designation: "6308-2Z",
    holder: "Holder DE-0311",
    quantity: 2,
    status: "active",
    createdAt: "12 Dec · 15:22",
    expiresAt: "13 Dec · 11:22",
    minutesLeft: 25,
    holdMinutes: 240,
  },
  {
    id: "RSV-0447",
    requestId: "SR-2398",
    designation: "NU 206 ECP",
    holder: "Holder DE-0288",
    quantity: 1,
    status: "expired",
    createdAt: "11 Dec · 10:05",
    expiresAt: "11 Dec · 14:05",
    minutesLeft: -2580,
    holdMinutes: 240,
  },
  {
    id: "RSV-0443",
    requestId: "SR-2391",
    designation: "6206-2RS",
    holder: "Holder DE-0088",
    quantity: 2,
    status: "expired",
    createdAt: "10 Dec · 16:40",
    expiresAt: "10 Dec · 20:40",
    minutesLeft: -4020,
    holdMinutes: 240,
  },
  {
    id: "RSV-0438",
    requestId: "SR-2385",
    designation: "6308-2Z",
    holder: "Holder DE-0195",
    quantity: 3,
    status: "completed",
    createdAt: "09 Dec · 09:12",
    expiresAt: "09 Dec · 13:12",
    minutesLeft: -4900,
    holdMinutes: 240,
  },
  {
    id: "RSV-0432",
    requestId: "SR-2379",
    designation: "SPB-1250-8M",
    holder: "Holder DE-0510",
    quantity: 1,
    status: "released",
    createdAt: "08 Dec · 11:30",
    expiresAt: "08 Dec · 15:30",
    minutesLeft: -5200,
    holdMinutes: 240,
  },
];

/** ------------------------------------------------------------------ */
/** Activity                                                            */
/** ------------------------------------------------------------------ */

export type ActivityKind =
  | "confirmed"
  | "mismatch"
  | "unavailable"
  | "timeout"
  | "reservation"
  | "request";

export type ActivityEvent = {
  id: string;
  at: string;
  day: string;
  kind: ActivityKind;
  title: string;
  detail: string;
  requestId: string;
  holder: string;
};

export const demoActivity: ActivityEvent[] = [
  {
    id: "A-1",
    at: "09:42",
    day: "13 Dec 2026",
    kind: "confirmed",
    title: "6205-2RS confirmed by holder",
    detail: "5 pcs · New · marking read on the shelf · 11 min round trip",
    requestId: "SR-2418",
    holder: "DE-0722",
  },
  {
    id: "A-2",
    at: "09:10",
    day: "13 Dec 2026",
    kind: "request",
    title: "Verification requested for NU 206 ECP",
    detail: "2 holders asked · demo channel · reminder after 45 min",
    requestId: "SR-2417",
    holder: "DE-0311",
  },
  {
    id: "A-3",
    at: "08:58",
    day: "13 Dec 2026",
    kind: "mismatch",
    title: "Designation mismatch on 32008 X",
    detail: "Holder answered 32009 X · different bore · excluded from matches",
    requestId: "SR-2416",
    holder: "DE-0088",
  },
  {
    id: "A-4",
    at: "08:41",
    day: "13 Dec 2026",
    kind: "unavailable",
    title: "SPB-1250-8M marked unavailable",
    detail: "Recorded stock 0 pcs · shelf empty · inventory record is stale",
    requestId: "SR-2415",
    holder: "DE-0510",
  },
  {
    id: "A-5",
    at: "08:22",
    day: "13 Dec 2026",
    kind: "timeout",
    title: "22210 E verification timed out",
    detail: "No answer in the 48 h window · holder removed from the list",
    requestId: "SR-2413",
    holder: "DE-0277",
  },
  {
    id: "A-6",
    at: "15:22",
    day: "12 Dec 2026",
    kind: "reservation",
    title: "Reservation RSV-0450 created",
    detail: "2 pcs of 6308-2Z held for 4 h · expiry 13 Dec 11:22",
    requestId: "SR-2414",
    holder: "DE-0311",
  },
  {
    id: "A-7",
    at: "14:02",
    day: "12 Dec 2026",
    kind: "unavailable",
    title: "6206-2RS rejected by rules",
    detail: "Bore 30 mm and outer diameter 62 mm · does not fit the 6205 envelope",
    requestId: "SR-2398",
    holder: "DE-0088",
  },
];

/** ------------------------------------------------------------------ */
/** Sourcing activity                                                   */
/** ------------------------------------------------------------------ */

export const sourcingActivity = {
  days: [
    { day: "30 Nov", requests: 3, confirmations: 2 },
    { day: "01 Dec", requests: 5, confirmations: 4 },
    { day: "02 Dec", requests: 2, confirmations: 2 },
    { day: "03 Dec", requests: 6, confirmations: 4 },
    { day: "04 Dec", requests: 4, confirmations: 3 },
    { day: "05 Dec", requests: 7, confirmations: 5 },
    { day: "06 Dec", requests: 3, confirmations: 2 },
    { day: "07 Dec", requests: 2, confirmations: 1 },
    { day: "08 Dec", requests: 5, confirmations: 4 },
    { day: "09 Dec", requests: 6, confirmations: 5 },
    { day: "10 Dec", requests: 4, confirmations: 3 },
    { day: "11 Dec", requests: 8, confirmations: 6 },
    { day: "12 Dec", requests: 6, confirmations: 5 },
    { day: "13 Dec", requests: 4, confirmations: 3 },
  ],
  totals: {
    requests: 64,
    confirmations: 49,
    medianAnswer: "14 min",
  },
};

/** ------------------------------------------------------------------ */
/** Helpers                                                             */
/** ------------------------------------------------------------------ */

export function requestStatusLabel(status: RequestStatus): string {
  switch (status) {
    case "sourcing":
      return "Sourcing";
    case "verifying":
      return "Verifying";
    case "reserved":
      return "Reserved";
    case "closed":
      return "Closed";
  }
}

export function verificationSummaryLabel(
  summary: VerificationSummary,
  holders: number,
): string {
  switch (summary) {
    case "confirmed":
      return holders > 0 ? `Confirmed · ${holders} holder${holders > 1 ? "s" : ""}` : "Confirmed";
    case "pending":
      return "Pending";
    case "mixed":
      return "Mixed replies";
    case "clarification":
      return "Needs clarification";
    case "none":
      return "Not started";
  }
}

export function reservationStatusLabel(status: ReservationStatus): string {
  switch (status) {
    case "active":
      return "Active";
    case "completed":
      return "Completed";
    case "expired":
      return "Expired";
    case "released":
      return "Released";
  }
}

export function formatHold(minutes: number): string {
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const rest = abs % 60;
  if (abs < 60) return `${abs} min`;
  return `${hours} h ${String(rest).padStart(2, "0")} min`;
}
