// Expanded evaluation set: realistic, messy inventory records.
//
// This set is separate from dev.test.ts and heldout.test.ts. It mixes tidy
// records with messy text, incomplete records, conflicting records, ambiguous
// codes and manufacturer-specific codes. Each case has one expected outcome.
//
// The expected outcome is the tier the rules in docs/matching.md should give,
// not a claim that the parts are engineering equivalents.
//
// Dimensions are standard catalogue boundary dimensions for these sizes.

import type { MatchOptions, PartInput } from "../../src/lib/matching/index.ts";
import { crossReference, engineerApproval } from "./helpers.ts";

export type ExpectedOutcome = "T1" | "T2" | "T3" | "T4" | "rejected";

export type EvaluationCase = {
  id: string;
  note: string;
  request: PartInput;
  candidate: PartInput;
  options?: MatchOptions;
  expected: ExpectedOutcome;
};

type Dims = [number, number, number];

function record(
  id: string,
  designation: string,
  dims: Dims | null,
  manufacturer?: string | null,
): PartInput {
  const part: PartInput = { id, designation };
  if (manufacturer !== undefined) part.manufacturer = manufacturer;
  if (dims) {
    part.boreMm = dims[0];
    part.outerDiameterMm = dims[1];
    part.widthMm = dims[2];
  }
  return part;
}

const D6205: Dims = [25, 52, 15];
const D6205_WIDE: Dims = [25, 52, 16];
const D6305: Dims = [25, 62, 17];
const D6222: Dims = [110, 200, 38];
const D6222_SLASH: Dims = [22, 50, 14];
const DNU206: Dims = [30, 62, 16];
const DMR205: Dims = [25, 52, 15];

/** The request of the set: a sealed 6205 deep groove ball bearing. */
const req = (): PartInput => record("REQ", "6205-2RS", D6205);

export const EVALUATION_CASES: EvaluationCase[] = [
  {
    id: "EV-01",
    note: "tidy record, exact designation and dimensions",
    request: req(),
    candidate: record("EV-01", "6205-2RS", D6205),
    expected: "T1",
  },
  {
    id: "EV-02",
    note: "lower case, brand word and a double space",
    request: req(),
    candidate: record("EV-02", "skf  6205 2rs", D6205, "skf"),
    expected: "T1",
  },
  {
    id: "EV-03",
    note: "manufacturer-specific seal suffix, SKF 2RS1",
    request: req(),
    candidate: record("EV-03", "SKF 6205-2RS1", D6205),
    expected: "T3",
  },
  {
    id: "EV-04",
    note: "manufacturer-specific seal suffix, NSK DDU",
    request: req(),
    candidate: record("EV-04", "NSK 6205DDU", D6205),
    expected: "T3",
  },
  {
    id: "EV-05",
    note: "manufacturer-specific seal suffix, NTN LLU",
    request: req(),
    candidate: record("EV-05", "NTN 6205LLU", D6205),
    expected: "T3",
  },
  {
    id: "EV-06",
    note: "the same designation, but the record width is wrong",
    request: req(),
    candidate: record("EV-06", "6205-2RS", D6205_WIDE),
    expected: "rejected",
  },
  {
    id: "EV-07",
    note: "record has no width",
    request: req(),
    candidate: { ...record("EV-07", "6205-2RS", D6205), widthMm: null },
    expected: "T4",
  },
  {
    id: "EV-08",
    note: "record has no outer diameter",
    request: req(),
    candidate: { ...record("EV-08", "6205-2RS", null), boreMm: 25, widthMm: 15 },
    expected: "T4",
  },
  {
    id: "EV-09",
    note: "two clearance codes on one record",
    request: req(),
    candidate: record("EV-09", "6205-2RS-C3-C4", D6205),
    expected: "T4",
  },
  {
    id: "EV-10",
    note: "unknown maker-specific suffix, SKF VA201",
    request: req(),
    candidate: record("EV-10", "6205-2RS-VA201", D6205),
    expected: "T4",
  },
  {
    id: "EV-11",
    note: "slash separator instead of a dash",
    request: req(),
    candidate: record("EV-11", "6205/2RS", D6205),
    expected: "T1",
  },
  {
    id: "EV-12",
    note: "wrong size series, 6305",
    request: req(),
    candidate: record("EV-12", "6305-2RS", D6305),
    expected: "rejected",
  },
  {
    id: "EV-13",
    note: "transposed digits, 6025",
    request: req(),
    candidate: record("EV-13", "6025-2RS", [125, 200, 25]),
    expected: "rejected",
  },
  {
    id: "EV-14",
    note: "roller bearing, no seal position in the designation",
    request: record("REQ", "NU206-ECP", DNU206),
    candidate: record("EV-14", "NU 206 ECP", DNU206),
    expected: "T1",
  },
  {
    id: "EV-15",
    note: "62/22 is not 6222",
    request: record("REQ", "6222-2RS", D6222),
    candidate: record("EV-15", "62/22-2RS", D6222_SLASH),
    expected: "rejected",
  },
  {
    id: "EV-16",
    note: "bore slash with a space before the suffix",
    request: record("REQ", "62/22 2RS", D6222_SLASH),
    candidate: record("EV-16", "62/22-2RS", D6222_SLASH),
    expected: "T1",
  },
  {
    id: "EV-17",
    note: "record has a C3 code, request has none",
    request: req(),
    candidate: record("EV-17", "6205-2RS-C3", D6205),
    expected: "T3",
  },
  {
    id: "EV-18",
    note: "shield code against seal code",
    request: req(),
    candidate: record("EV-18", "6205ZZ", D6205),
    expected: "T3",
  },
  {
    id: "EV-19",
    note: "same designation from two makers",
    request: record("REQ", "SKF 6205-2RS", D6205),
    candidate: record("EV-19", "FAG 6205-2RS", D6205),
    expected: "T1",
  },
  {
    id: "EV-20",
    note: "complete synthetic cross-reference between two designations",
    request: req(),
    candidate: record("EV-20", "MR205-2RS", DMR205),
    options: { crossReferences: [crossReference()] },
    expected: "T2",
  },
  {
    id: "EV-21",
    note: "cross-reference with no source link is ignored",
    request: req(),
    candidate: record("EV-21", "MR205-2RS", DMR205),
    options: { crossReferences: [crossReference({ sourceUrl: "" })] },
    expected: "rejected",
  },
  {
    id: "EV-22",
    note: "qualified alternative with the engineer acknowledgement",
    request: req(),
    candidate: record("EV-22", "6205-ZZ", D6205),
    options: { engineerAcknowledgement: engineerApproval },
    expected: "T3",
  },
  {
    id: "EV-23",
    note: "record does not state the bore, but the designation does",
    request: req(),
    candidate: { ...record("EV-23", "6205-2RS", D6205), boreMm: null },
    expected: "T1",
  },
  {
    id: "EV-24",
    note: "record states a bore that the designation contradicts",
    request: req(),
    candidate: record("EV-24", "6205-2RS", [30, 52, 15]),
    expected: "rejected",
  },
  {
    id: "EV-25",
    note: "free text instead of a designation",
    request: req(),
    candidate: record("EV-25", "BRG UNKNOWN", null),
    expected: "rejected",
  },
  {
    id: "EV-26",
    note: "two seal codes on one record",
    request: req(),
    candidate: record("EV-26", "6205-2RS-ZZ", D6205),
    expected: "T4",
  },
  {
    id: "EV-27",
    note: "record text has an inventory note after the designation",
    request: req(),
    candidate: record("EV-27", "6205-2RS (old stock)", D6205),
    expected: "T4",
  },
  {
    id: "EV-28",
    note: "heavy contact seal against standard contact seal",
    request: req(),
    candidate: record("EV-28", "6205-2RSH", D6205),
    expected: "T3",
  },
  {
    id: "EV-29",
    note: "both records omit the width, so neither states it",
    request: { ...record("REQ", "6205-2RS", D6205), widthMm: null },
    candidate: { ...record("EV-29", "6205-2RS", D6205), widthMm: null },
    expected: "T4",
  },
  {
    id: "EV-30",
    note: "FAG-specific suffix RSR is not in the code table",
    request: req(),
    candidate: record("EV-30", "FAG 6205-2RSR", D6205),
    expected: "T4",
  },
  {
    id: "EV-31",
    note: "the same cage code, written with a space",
    request: record("REQ", "6205-2RS-TN9", D6205),
    candidate: record("EV-31", "6205 2RS TN9", D6205),
    expected: "T1",
  },
  {
    id: "EV-32",
    note: "different cage codes",
    request: record("REQ", "6205-2RS-TN9", D6205),
    candidate: record("EV-32", "6205-2RS-M", D6205),
    expected: "T3",
  },
  {
    id: "EV-33",
    note: "clearance-like code that is not in the clearance table",
    request: req(),
    candidate: record("EV-33", "6205-2RS-C9", D6205),
    expected: "T4",
  },
  {
    id: "EV-34",
    note: "open bearing against an open bearing",
    request: record("REQ", "6205", D6205),
    candidate: record("EV-34", "6205", D6205),
    expected: "T1",
  },
  {
    id: "EV-35",
    note: "open request against a sealed record",
    request: record("REQ", "6205", D6205),
    candidate: record("EV-35", "6205-2RS", D6205),
    expected: "T3",
  },
];
