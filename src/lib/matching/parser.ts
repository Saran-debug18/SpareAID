import {
  cageFromDesignation,
  clearanceFromDesignation,
  sealFromDesignation,
} from "./conventions.ts";
import type {
  AttributeValue,
  ParseIssue,
  ParsedDesignation,
  SuffixToken,
} from "./types.ts";
import { known, unknown } from "./values.ts";

/**
 * Bearing designation parser.
 *
 * The parser is deliberately small and literal. It reads one base designation
 * and a list of suffix codes. It does not guess, does not correct digits and
 * does not merge codes that are not identical.
 *
 * Grammar:
 *
 *   [MANUFACTURER] PREFIX? DIGITS ('/' BORE)? SEPARATOR? SUFFIX...
 *
 *   PREFIX     0-4 letters, for example "NU", "NUP", "QJ"
 *   DIGITS     2-5 digits, for example "6205"
 *   BORE       '/' plus 1-3 digits that end the base, for example "62/22"
 *   SEPARATOR  '-' or '/', for example in "6205-2RS" or "6205/2RS"
 *   SUFFIX     code tokens such as "2RS", "C3", "TN9"
 *
 * A slash is a separator only when the text after it is not a digits-only
 * bore code. "62/22" keeps its slash. "6205/2RS" loses the slash. No slash is
 * ever removed from the whole string.
 */

const CLEARANCE_LABELS: Record<string, string> = {
  C1: "Clearance below C2",
  C2: "Clearance below normal",
  CN: "Normal clearance",
  C3: "Clearance above normal",
  C4: "Clearance above C3",
  C5: "Clearance above C4",
};

const SEAL_LABELS: Record<string, string> = {
  RS: "Contact seal, one side",
  "2RS": "Contact seal, both sides",
  RS1: "Contact seal variant 1, one side",
  "2RS1": "Contact seal variant 1, both sides",
  RSH: "Heavy contact seal, one side",
  "2RSH": "Heavy contact seal, both sides",
  RSL: "Low-friction contact seal, one side",
  "2RSL": "Low-friction contact seal, both sides",
  Z: "Shield, one side",
  ZZ: "Shield, both sides",
  "2Z": "Shield, both sides",
  ZR: "Shield with seal ring, one side",
  DDU: "Rubber seal, both sides (NSK style code)",
  LLU: "Rubber seal, both sides (NTN style code)",
};

const CAGE_LABELS: Record<string, string> = {
  J: "Pressed steel cage",
  J1: "Pressed steel cage, variant 1",
  M: "Machined brass cage",
  MA: "Machined brass cage, outer ring centred",
  MB: "Machined brass cage, inner ring centred",
  TN9: "Moulded PA66 cage",
  TVP2: "Moulded PA66 cage, glass fibre reinforced",
  TVH: "Moulded PA66 cage, fibre reinforced",
  P: "Moulded glass fibre cage",
  PH: "Moulded glass fibre cage, variant",
  Y: "Pressed brass cage",
  F: "Machined steel cage",
};

const OTHER_LABELS: Record<string, string> = {
  X: "Changed design or boundary dimensions",
  E: "Optimised internal design",
  EC: "Optimised internal design, modified",
  ECP: "Optimised internal design, moulded PA66 cage",
  ECJ: "Optimised internal design, pressed steel cage",
  ECM: "Optimised internal design, machined brass cage",
  N: "Snap ring groove in the outer ring",
  NR: "Snap ring groove and snap ring",
  GJN: "Grease fill variant",
};

/**
 * Brand tokens the parser can recognise at the start of a designation.
 * The list is short on purpose. An unknown word stays part of the designation.
 */
const MANUFACTURER_TOKENS = new Set([
  "SKF",
  "FAG",
  "INA",
  "NSK",
  "NTN",
  "KOYO",
  "NACHI",
  "TIMKEN",
  "TORRINGTON",
  "BARDEN",
  "SNR",
  "ZKL",
  "NKE",
  "GMN",
  "EZO",
  "ISB",
  "ZWZ",
  "HRB",
  "LYC",
  "IJK",
  "FYH",
  "RBC",
  "MCGILL",
  "RHP",
  "SCHAEFFLER",
]);

/**
 * Core pattern. The bore group needs a lookahead so that "6205/2RS" does not
 * take "2" as a bore code: the group must end the base or meet a separator.
 */
const CORE_PATTERN = /^([A-Z]{0,4})\s*-?\s*(\d{2,5})(?:\/(\d{1,3})(?=$|[-\s]))?/;

export type ParseOptions = {
  /** Manufacturer stated on the record. It overrides a brand token in the text. */
  manufacturer?: string | null;
};

function issue(code: ParseIssue["code"], message: string): ParseIssue {
  return { code, message };
}

function emptyParse(raw: string, reason: string, code: ParseIssue["code"]): ParsedDesignation {
  return {
    raw,
    ok: false,
    base: null,
    prefix: null,
    digits: null,
    boreCode: null,
    seal: unknown("no seal or shield suffix and no base designation"),
    clearance: unknown("no clearance suffix and no base designation"),
    cage: unknown("no cage suffix and no base designation"),
    otherSuffixes: [],
    unknownSuffixes: [],
    manufacturer: unknown("no manufacturer given"),
    canonical: null,
    display: null,
    unambiguous: false,
    issues: [issue(code, reason)],
  };
}

function takeLeadingManufacturer(text: string): { brand: string; rest: string } | null {
  const separated = /^([A-Z0-9&-]{2,16})[\s-]+(.+)$/.exec(text);
  if (separated) {
    const brand = separated[1];
    const rest = separated[2].trim();
    if (MANUFACTURER_TOKENS.has(brand) && /\d/.test(rest)) return { brand, rest };
  }

  // Messy records often join the brand to the designation: "SKF6205-2RS".
  // Only a known brand word is removed, and only when digits follow it.
  const joined = /^([A-Z]{2,16})(\d.*)$/.exec(text);
  if (joined && MANUFACTURER_TOKENS.has(joined[1])) {
    return { brand: joined[1], rest: joined[2] };
  }

  return null;
}

function classifyToken(code: string): SuffixToken {
  if (CLEARANCE_LABELS[code]) {
    return { code, class: "clearance", meaning: CLEARANCE_LABELS[code] };
  }
  if (SEAL_LABELS[code]) {
    return { code, class: "seal", meaning: SEAL_LABELS[code] };
  }
  if (CAGE_LABELS[code]) {
    return { code, class: "cage", meaning: CAGE_LABELS[code] };
  }
  if (OTHER_LABELS[code]) {
    return { code, class: "other", meaning: OTHER_LABELS[code] };
  }
  return {
    code,
    class: "unknown",
    meaning: "Code is not in this engine's code table.",
  };
}

/**
 * Pick one value for a suffix class.
 *
 * No suffix means the value that the documented convention gives, and only
 * where the convention applies to this bearing type. See conventions.ts.
 * Two different codes of the same class are an ambiguity, not a value.
 */
function readSingleCode(
  tokens: SuffixToken[],
  omitted: () => AttributeValue<string>,
  issues: ParseIssue[],
): AttributeValue<string> {
  if (tokens.length === 0) return omitted();
  if (tokens.length === 1) {
    return known(tokens[0].code, "suffix code in the designation");
  }
  const codes = tokens.map((token) => token.code).join(", ");
  issues.push(
    issue(
      "AMBIGUOUS_SUFFIX",
      `The designation has more than one code for the same attribute: ${codes}.`,
    ),
  );
  return unknown(`more than one code for the same attribute: ${codes}`);
}

/** One token per attribute for the canonical identity string. */
function identityToken(value: AttributeValue<string>): string {
  if (value.state === "known") return value.value;
  return value.state === "not_applicable" ? "NA" : "?";
}

function byCode(a: SuffixToken, b: SuffixToken): number {
  return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
}

export function parseBearingDesignation(
  rawInput: string,
  options: ParseOptions = {},
): ParsedDesignation {
  const raw = typeof rawInput === "string" ? rawInput.trim() : "";

  if (raw.length === 0) {
    return emptyParse(raw, "The designation is empty.", "EMPTY");
  }

  let text = raw.replace(/\s+/g, " ").toUpperCase();

  // ------------------------------------------------------ manufacturer ---
  let manufacturer: AttributeValue<string>;
  const declared = options.manufacturer?.trim();

  if (declared) {
    manufacturer = known(
      declared.replace(/\s+/g, " ").toUpperCase(),
      "stated on the record",
    );
  } else {
    manufacturer = unknown("no manufacturer given");
  }

  const brand = takeLeadingManufacturer(text);
  if (brand) {
    if (!declared) {
      manufacturer = known(brand.brand, "brand token at the start of the designation");
    }
    text = brand.rest;
  }

  // -------------------------------------------------------------- core ---
  const core = CORE_PATTERN.exec(text);
  if (!core) {
    return emptyParse(
      raw,
      "No base designation was found. A bearing designation starts with 2-5 digits, for example 6205 or 62/22.",
      "UNPARSABLE",
    );
  }

  const prefix = core[1] ? core[1] : null;
  const digits = core[2];
  const boreCode = core[3] ? core[3] : null;
  const base = `${prefix ?? ""}${digits}${boreCode ? `/${boreCode}` : ""}`;
  const rest = text.slice(core[0].length).replace(/^[\s/-]+/, "");
  const tokens = rest.length > 0 ? rest.split(/[\s/-]+/).filter(Boolean) : [];

  const issues: ParseIssue[] = [];
  const classified = tokens.map(classifyToken);

  const unknownSuffixes = classified.filter((token) => token.class === "unknown");
  for (const token of unknownSuffixes) {
    issues.push(
      issue(
        "UNKNOWN_SUFFIX",
        `The suffix "${token.code}" is not in this engine's code table. The designation is not fully understood.`,
      ),
    );
  }

  const facts = { prefix, digits };
  const seal = readSingleCode(
    classified.filter((token) => token.class === "seal"),
    () => sealFromDesignation(facts),
    issues,
  );
  const clearance = readSingleCode(
    classified.filter((token) => token.class === "clearance"),
    () => clearanceFromDesignation(facts),
    issues,
  );
  const cage = readSingleCode(
    classified.filter((token) => token.class === "cage"),
    () => cageFromDesignation(facts),
    issues,
  );

  const otherSuffixes = classified
    .filter((token) => token.class === "other")
    .sort(byCode);
  const sortedUnknown = unknownSuffixes.slice().sort(byCode);

  const canonicalParts = [base];
  canonicalParts.push(identityToken(seal));
  canonicalParts.push(identityToken(clearance));
  canonicalParts.push(identityToken(cage));
  for (const token of otherSuffixes) canonicalParts.push(token.code);
  for (const token of sortedUnknown) canonicalParts.push(token.code);

  const displayParts = [base];
  for (const token of classified) {
    if (token.class !== "unknown") displayParts.push(token.code);
  }
  for (const token of sortedUnknown) displayParts.push(token.code);

  return {
    raw,
    ok: true,
    base,
    prefix,
    digits,
    boreCode,
    seal,
    clearance,
    cage,
    otherSuffixes,
    unknownSuffixes: sortedUnknown,
    manufacturer,
    canonical: canonicalParts.join("-"),
    display: displayParts.join("-"),
    unambiguous: issues.every((entry) => entry.code !== "AMBIGUOUS_SUFFIX"),
    issues,
  };
}

/** Canonical identity string, or null when the text is not a designation. */
export function canonicalizeDesignation(
  raw: string,
  options: ParseOptions = {},
): string | null {
  return parseBearingDesignation(raw, options).canonical;
}
