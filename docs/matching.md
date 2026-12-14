# Bearing matching engine (phase 1)

A pure TypeScript module that reads bearing designations and classifies stock
candidates against a request. It does not touch Prisma, an API route, the
frontend, Groq or Telegram. It reads no database and writes nothing.

Code: `src/lib/matching/`

| File | Purpose |
| --- | --- |
| `types.ts` | Data shapes for parsed parts, comparisons, candidates |
| `values.ts` | Known, unknown and not-applicable values |
| `conventions.ts` | Written suffix conventions and where they apply |
| `parser.ts` | Designation parser |
| `dimensions.ts` | Which dimensions a designation establishes |
| `evidence.ts` | Cross-reference record checks |
| `engine.ts` | Tier rules and ranking |
| `index.ts` | Public exports |

```ts
import { matchRequest, parseBearingDesignation } from "~/lib/matching";

const result = matchRequest(
  { designation: "6205-2RS", boreMm: 25, outerDiameterMm: 52, widthMm: 15 },
  [{ id: "INV-1", designation: "6205-2RS", boreMm: 25, outerDiameterMm: 52, widthMm: 15 }],
);

result.matches[0].tier; // "T1"
```

## 1. What the parser reads

```
[MANUFACTURER] PREFIX? DIGITS ('/' BORE)? SEPARATOR? SUFFIX...
```

| Part | Example | Result |
| --- | --- | --- |
| Prefix | `NU 206`, `QJ 210` | `NU`, `QJ` |
| Digits | `6205`, `22210`, `6205` in `6205-2RS` | `6205`, `22210`, `6205` |
| Bore code | `/22` in `62/22` | `62/22` |
| Separator | `-`, ` `, `/` between base and suffix | removed |
| Seal / shield | `2RS`, `2RSH`, `ZZ`, `2Z`, `Z`, `RS1` | seal code |
| Clearance | `C1`, `C2`, `CN`, `C3`, `C4`, `C5` | clearance code |
| Cage | `J`, `J1`, `M`, `MA`, `MB`, `TN9`, `TVP2`, `P`, `PH` | cage code |
| Other | `X`, `E`, `ECP`, `N`, `NR`, `GJN` | other code |
| Unknown | anything else | unknown code, kept as written |

The parser returns the raw text, the base designation, the prefix, the digits,
the bore code, one value for each attribute, the list of other codes, the list
of unknown codes, the manufacturer when it is known, and two strings:

- `canonical`: the identity string. It includes the value of every attribute,
  also a value that a documented convention gives.
- `display`: base plus the codes that were written, in canonical order.

## 2. Formatting and slashes

| Input | `display` | `canonical` |
| --- | --- | --- |
| `6205-2RS` | `6205-2RS` | `6205-2RS-CN-NO-CODE` |
| `6205 2RS` | `6205-2RS` | `6205-2RS-CN-NO-CODE` |
| `6205/2RS` | `6205-2RS` | `6205-2RS-CN-NO-CODE` |
| `62/22-2RS` | `62/22-2RS` | `62/22-2RS-CN-NO-CODE` |
| `6205` | `6205` | `6205-OPEN-CN-NO-CODE` |
| `NU206-ECP` | `NU206-ECP` | `NU206-NA-CN-NO-CODE-ECP` |

A slash is a separator only when the text after it is not a digits-only bore
code. `62/22` keeps its slash, so `62/22` and `6222` stay different parts. The
parser never removes slashes from the whole string.

Suffix order does not matter: `6205-C3-2RS` and `6205-2RS C3` give the same
identity. Codes are matched as whole tokens, so `2RSH` is not read as `2RS` plus
`H`, and `ZZ` is not read as `Z` plus `Z`.

## 3. Known, unknown and not applicable

Every attribute is one of:

| State | Meaning | Equal to another value? |
| --- | --- | --- |
| `known` | The text states it, or a written convention gives it | Yes, when the values are identical |
| `unknown` | The record does not state it | Never |
| `not_applicable` | The designation system has no such position | Only to another `not_applicable` |

Two `unknown` values are not equal. A missing value never fills a gap in
another record.

Each known value also records where it comes from:

| Provenance | Meaning | Example in a comparison row |
| --- | --- | --- |
| `stated` | The text or the record states it | `2RS`, `25 (stated)` |
| `convention` | A written convention gives it for an omitted code | `OPEN (by convention)`, `NO-CODE (by convention)` |
| derived | The bore rule gives it from the designation | `25 (derived from the designation)` |

A T1 that rests on a convention value says so in its reason and in the
comparison rows. It never calls such a value stated. The audit report
`docs/matching-audit.md` records the checks.

### Omitted suffix conventions

The engine gives a value for an absent suffix only when `conventions.ts` says
the convention applies. Each rule has a written basis. The basis is copied into
the `source` field of the value.

| Absent suffix | Value | Applies to | Basis |
| --- | --- | --- | --- |
| Seal or shield | `OPEN` | Radial ball bearings only | No seal or shield code written: open bearing, per the ball bearing designation convention |
| Clearance | `CN` | Every parsed designation | No clearance code written: normal clearance, per the clearance grade convention |
| Cage | `NO-CODE` | Every parsed designation | No cage code written: the cage is not identified. Only the absence of a cage code is known, not a cage material or design |

`NO-CODE` is not a cage. It states that the designation gives no cage code. It
compares equal only to another `NO-CODE`. It never equals `TN9`, `M` or any
other cage code, and a test proves this.

A radial ball bearing means: letter prefix empty, `MR`, `W`, `IC` or `QJ`, and
a series that starts with 60, 62, 63, 64, 68, 69, 16, 42, 43 or 44.

For other bearing types the seal position does not exist. The seal value is
`not_applicable`, never `OPEN`. A seal code on such a record is a difference,
not an equal value. Example: `NU206` against `NU206-2RS` is T3, not T1.

Bore, outer diameter, width and manufacturer have no suffix convention. If a
record leaves one out and no dimension rule applies, the value is `unknown`.

## 4. Dimensions

The engine separates a value that the designation establishes from a value that
only an external record can give.

| Dimension | Source | Rule |
| --- | --- | --- |
| Bore | Designation or record | See the bore rule below |
| Outer diameter | Record only | Dimension series table or measurement. The engine has no table |
| Width | Record only | Dimension series table or measurement. The engine has no table |

Bore rule, in this order:

1. A slash bore code gives the bore directly: `62/22` gives 22 mm.
2. Bore code 00, 01, 02 or 03 gives 10, 12, 15 or 17 mm.
3. Bore code 04 to 95 gives 5 mm per code: `6205` gives 25 mm.
4. Anything else is not established. A two-digit base (`62`) gives no bore.

The rule needs at least three digits after the prefix. It reads the last two
digits. `6222` gives 110 mm and `62/22` gives 22 mm.

A record may state a dimension. A stated value wins over a derived value. When a
stated bore disagrees with the bore that the designation gives, the record is
rejected as `DIMENSION_CONTRADICTION`. A request with such a contradiction
throws `MatchingInputError`.

The engine never asks for a dimension twice. When the designation gives the
bore and the record leaves it out, the bore is still established, so the
candidate can reach T1. The comparison row shows the value and its source, for
example `25 (derived from the designation)`.

## 5. Matching and tiers

1. Candidate text does not parse: rejected, `PARSE_FAILED`.
2. Base designation differs:
   - a complete cross-reference links the two parts: continue to step 4 with T2
     as the target tier;
   - no usable cross-reference: rejected, `BASE_DESIGNATION_MISMATCH`.
3. Base designation is equal: continue to step 4.
4. Two codes for one attribute: T4, `UNVERIFIED_AMBIGUOUS_DESIGNATION`.
5. Unknown suffix code: T4, `UNVERIFIED_UNKNOWN_SUFFIX`.
6. A required attribute is not stated: T4, `UNVERIFIED_MISSING_ATTRIBUTES`.
7. The record states a dimension that its own designation contradicts:
   rejected, `DIMENSION_CONTRADICTION`.
8. Two stated dimensions differ: rejected, `DIMENSION_CONTRADICTION`.
9. Every required attribute is equal: T1 (`EXACT_MATCH`) or T2
   (`CROSS_REFERENCE`).
10. Otherwise at least one attribute differs: T3. The candidate goes to
    `matches` only with an acknowledgement; without it, it goes to
    `pendingAcknowledgement`.

T4 is never ranked and never shown in normal results. `rank` is `null` for it.

### Evidence required for each tier

| Tier | Evidence required |
| --- | --- |
| T1 | Parseable, unambiguous base designation with no unknown suffix. Same base. Seal, clearance, cage and other suffixes stated or given by an applicable convention; a convention value is marked as such in the comparison row and in the reason. Bore known from the record or from the bore rule. Outer diameter and width stated on both records. No stated dimension contradicts a designation. Every required attribute equal |
| T2 | The same conditions as T1, plus a complete cross-reference record: id, both designations, source name, http(s) link, publisher, ISO 8601 read date. The record must name the exact canonical pair |
| T3 | The same conditions as T1 except that one or more required attributes differ. The differences are listed with values. An engineer must acknowledge before the candidate is ranked |
| T4 | Shown when the data cannot prove or disprove a match: ambiguity, unknown suffix, or a missing required attribute. Never ranked |

## 6. Cross-reference evidence (T2)

T2 does not come from name similarity or from a brand list. It needs a record
with all of these fields: `id`, `fromDesignation`, `toDesignation`,
`sourceName`, `sourceUrl` (http or https), `publishedBy` and `retrievedAt` (an
ISO 8601 date).

- An incomplete record is ignored, and the result gets a warning that names the
  missing fields.
- The record must link the exact canonical designations. The order of
  `fromDesignation` and `toDesignation` does not matter.
- When the record names a manufacturer, the part must state the same
  manufacturer. If the part does not state a manufacturer, the record is not
  used.
- The engine never creates a cross-reference. This repository contains no real
  cross-reference records. The records in the tests are marked as synthetic.

## 7. T3 and the engineer

T3 is a qualified alternative. It keeps the base designation, so the boundary
dimensions match by construction, and it lists every attribute that differs.
It is a proposal, not a result. The caller must pass an acknowledgement:

```ts
matchRequest(request, candidates, {
  engineerAcknowledgement: {
    acknowledged: true,
    acknowledgedBy: "engineer@example.invalid",
    acknowledgedAt: "2026-12-14T09:30:00.000Z",
    note: "Accepted for the packing line only.",
  },
});
```

The acknowledgement is copied to the candidate. Without a valid one, the
candidate is not ranked and is not part of `matches`. A valid acknowledgement
must set `acknowledged: true`, name the person in `acknowledgedBy` and give an
ISO 8601 time in `acknowledgedAt`. A bare `acknowledged: true` is ignored,
because it records no decision by a person.

## 8. Tests

| Command | What it runs |
| --- | --- |
| `npm run test:matching` | 20 development tests |
| `npm run test:matching:heldout` | 20 frozen held-out tests |
| `npm run test:matching:attributes` | 13 attribute and dimension tests |
| `npm run test:matching:audit` | 39 provenance, real-designation and tier tests |
| `npm run eval:matching` | 35-case expanded evaluation; writes a report |

All use Node's test runner and Node type stripping. No build step is needed.

Development tests: parser attributes, three separator variants, bore slash,
`6205` against `6305`, `2RS` against `ZZ`, `C3` against normal clearance, `2RS`
against `2RSH`, missing width, transposed digits, ambiguity, unknown suffix, T1,
T2, T3 with and without acknowledgement, ignored evidence, hidden T4,
manufacturer token, dimension contradiction.

Development test 18 used a missing bore. The bore is now derived from the
designation, so the fixture uses the missing width instead. The assertions are
unchanged.

Attribute tests (added in rule set MA-1.1): the open convention and its written
basis, the roller bearing seal position, T1 for a roller bearing without an
invented seal, a seal code as a difference on a roller bearing, `NO-CODE`
against a stated cage, two records that both omit the width, the bore from the
designation, the outer diameter and width as record-only values, a stated bore
that its designation contradicts, a contradicting request, the bore rule, and a
two-digit base that gives no bore.

Held-out tests were written before the engine was run against them and frozen
in git first:

```
commit 83458baadb3f87fee472e9e6406573c3ce9eb55c
file   tests/matching/heldout.test.ts
blob   46ab1464b77c0cda225eb221e8a1bf5f326eed5c
```

The file and its blob hash were the same after the MA-1.1 change. Do not edit
the held-out file to make the engine pass. Record a failure before you change
the engine.

## 9. Expanded evaluation

`npm run eval:matching` runs 35 labelled cases from realistic messy inventory
records: lower case text, brand words, spaces and slashes, manufacturer-specific
suffixes, unknown suffixes, ambiguous codes, missing dimensions, conflicting
dimensions and inventory notes. The report is `docs/matching-evaluation.md`.

| Outcome | Cases expected | Cases classified | False positives | False negatives |
| --- | --- | --- | --- | --- |
| T1 | 9 | 9 | 0 | 0 |
| T2 | 1 | 1 | 0 | 0 |
| T3 | 9 | 9 | 0 | 0 |
| T4 | 9 | 9 | 0 | 0 |
| rejected | 7 | 7 | 0 | 0 |

These are counts, not accuracy. The set is small, the labels come from the same
rules the engine uses, and one cross-reference record is synthetic. Use the
counts to find rule mistakes, not to claim general performance.

## 10. Limits

The engine proves only what the rules above check. It is not an engineering
equivalence check.

1. **Only the bore comes from a designation.** The outer diameter and the width
   need a stated value from a catalogue or a measurement. Most stock records
   today have no dimensions, so most real candidates will not reach T1.
2. **Bore rule scope.** The rule assumes a metric designation of the standard
   series. Inch bearings and non-standard sizes must state the bore, or the
   record is rejected when a stated bore disagrees with the rule, or the
   candidate stays at T4 when the rule gives nothing.
3. **Conventions are still assumptions.** `OPEN`, `CN` and `NO-CODE` come from
   the designation system, not from the part. A record that leaves the seal out
   is not the same as a record that a person examined. Two makers can use
   different standard cages even when both write no cage code.
4. **Code tables are short.** A code outside the tables becomes an unknown
   suffix. This blocks T1 to T3. The block is safe, but common codes will be
   missed until the tables grow. `2RSR`, `VA201` and similar codes stay unknown.
5. **Codes are never merged.** `2RS` and `2RS1`, `ZZ` and `2Z`, `CN` and an
   omitted clearance suffix are handled as written, except for the written
   conventions above. Real equivalence between such codes needs a
   cross-reference record.
6. **No internal geometry.** Contact angle, load rating, internal design, heat
   treatment, tolerance class, grease and speed rating are not read. Two parts
   with the same designation and the same dimensions can still differ in these
   attributes.
7. **Manufacturer-specific suffixes.** A suffix that is not in the table blocks
   T1. A maker-specific code that is in the table (for example `DDU` or `2RS1`)
   stays a different code and sets T3 at most.
8. **Ambiguity is not resolved.** Two codes for one attribute make the
   designation ambiguous. The engine never picks one.
9. **Digits are not corrected.** `6205` and `6025` are different parts. A typing
   error becomes a rejection, not a near match.
10. **Base designations longer than five digits** are not parsed as one number.
    The extra characters become an unknown suffix.
11. **The request must parse and must not be ambiguous.** `matchRequest` throws
    `MatchingInputError` for such a request, and for a request whose stated
    bore contradicts its designation.
12. **Inventory notes are not stripped.** `6205-2RS (old stock)` becomes an
    unknown suffix and stays at T4. A person must clean the record.
13. **T2 is only as good as its record.** The engine checks that a record is
    complete and that it names the pair. It cannot check that the publication
    exists or that the claim in it is correct. A person must review the source.
14. **No quantity, price, distance or freshness logic.** The engine classifies
    fit only. Reservation, availability and ranking by distance are later
    phases.
15. **The seal-position series list is short.** Series 60, 62, 63, 64, 68, 69,
    16, 42, 43 and 44, and the prefixes `MR`, `W`, `IC` and `QJ`, are treated as
    radial ball bearings. Other ball families, for example self-aligning `22xx`,
    report the seal as `not_applicable`. The tier is the same either way: an
    open record against a sealed record is T3. The label can mislead.
16. **A stated dimension has no origin.** The engine knows a value is stated or
    derived, but not whether it came from a catalogue, a measurement or a
    guess.

See `docs/matching-audit.md` for the MA-1.2 audit: provenance, real
manufacturer designations, unsupported codes and the readiness verdict.

## 11. Git state

The folder had no Git repository before this work. `git init` was run inside the
existing project, so the phase 1 freeze commit tracked only the engine and its
tests.

| Item | Value |
| --- | --- |
| Frozen commit | `83458baadb3f87fee472e9e6406573c3ce9eb55c`, preserved and not amended |
| Baseline commit | the commit after the freeze commit. It adds the complete existing application, `.gitignore`, the matching audit and the docs |
| Remote | none, and none configured |
| Held-out blob | `46ab1464b77c0cda225eb221e8a1bf5f326eed5c`, the same as in the freeze commit |

The application files (`app/`, `components/`, `lib/`, `prisma/`, `public/`,
`scripts/`, `docs/`, and `src/lib/*.ts` outside the matching folder) were
untracked. This is not a lost history: they were never in a repository. The
baseline commit adds them. `.env` stays ignored. No file was reset, deleted or
rewritten. The freeze commit is intact.

## 12. Run results (2026-12-14)

| Check | Result |
| --- | --- |
| `npm run test:matching` | 20 tests, 20 pass, 0 fail |
| `npm run test:matching:heldout` | 20 tests, 20 pass, 0 fail; file unchanged since the freeze |
| `npm run test:matching:attributes` | 13 tests, 13 pass, 0 fail |
| `npm run test:matching:audit` | 39 tests, 39 pass, 0 fail |
| `npm run eval:matching` | 35 cases, 35 correct, 0 wrong |
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0, routes unchanged |

Rule set version: `MA-1.2`. Version 1.1 scoped the suffix conventions, renamed
the cage token to `NO-CODE`, and moved the bore rule into
`dimensions.ts`. Version 1.2 adds the `provenance` field to known values, marks
convention values in comparison rows, corrects the T1 reason text, splits a
known brand word that is joined to the designation, and requires an
acknowledgement to name a person and a time.
