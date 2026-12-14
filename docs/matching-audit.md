# Matching engine MA-1.2: integration audit

Date: 2026-12-14. Scope: `conventions.ts`, `dimensions.ts`, `parser.ts`,
`engine.ts`, tier rules, real designations and Git state.

No API route, database schema or frontend file changed. No matching rule was
weakened. The frozen held-out file was not touched.

## 1. Verdict

The engine is ready for API integration as a **classifier with visible
provenance**, under these conditions:

1. Show the comparison rows, including the `(by convention)` and
   `(derived from the designation)` marks. Do not present a T1 as an
   engineering equivalence.
2. Keep T3 acknowledgement-gated and keep T4 out of normal results.
3. Treat every number in a stock record as unverified input until the record
   names its source.
4. Review cross-manufacturer T1 results by hand. Two makers can write the same
   designation and use different standard cages.

It is not ready for automatic reservation or for "this part is equivalent"
claims.

## 2. Issues found, by severity

### High

**H1. The T1 reason claimed that every attribute was stated.** Some values
(`OPEN`, `CN`, `NO-CODE`) come from a written convention, not from the text.
The result presented them as written. Fixed in MA-1.2: each known value now
carries `provenance` (`stated` or `convention`); comparison rows mark
convention values; the T1 message counts and names the convention rows.
Tests P1 to P6.

**H2. A T1 can rest on convention values only.** Example: `6205` against
`6205` is T1 with seal, clearance and cage all from conventions. Across
manufacturers the "no cage code" value hides the fact that the two makers may
use different standard cages. This is not a code defect; it is a limit of what
a designation proves. The result now states it, and section 5 lists it again.
Tests P4, R5 and the existing H12.

### Medium

**M1. Common official codes are unreadable, so real records stay at T4.** The
parser keeps these safe, but they cannot match:

| Code | Maker | Official meaning | Engine result |
| --- | --- | --- | --- |
| `2RSR` | FAG | Contact seal, both sides | T4, unknown suffix |
| `2RZ` | SKF | Non-contact seal, both sides | T4, unknown suffix |
| `VV` | NSK | Non-contact seals, both sides | T4, unknown suffix |
| `CM` | NSK | Clearance for electric motors | T4, unknown suffix |
| `E1` | FAG | Internal design variant | T4, unknown suffix |
| `2RS1TN9` | SKF | Two suffixes written together | T4, unknown suffix |
| `6205.C3` | any | Dot used as a separator | T4, unknown suffix |
| `E2.6205-2Z` | SKF | E2 prefix with a dot | rejected, not parsed |

The safe direction is a false negative, never a false match. The engine does
not merge these codes with `2RS` or `CN`. Adding them is a later change and
needs a documented source for each code.

**M2. A brand joined to the designation was read as part of the base.** For
`SKF6205-2RS` the base became `SKF6205`, so the record never matched a clean
`6205`. Fixed: a known brand word directly before digits is split off. Test
R2. An unknown leading word still stays in the base, so the change is narrow.

**M3. A stated dimension has no origin.** The engine distinguishes a stated
value from a value that the designation derives, but it cannot tell a catalogue
value from a typed value or a guess. Tests P7 and P8. Integration must treat
stated numbers as input to verify.

**M4. The seal-position list is short.** `isRadialBallBearing` lists series 60,
62, 63, 64, 68, 69, 16, 42, 43 and 44, plus `MR`, `W`, `IC` and `QJ`. A
self-aligning ball bearing such as `2208` therefore reports the seal as
`not_applicable`, although the family does have a seal position (NSK lists
`2208-2RS`). The tier outcome is unchanged: an open record against a sealed
record is T3 either way. Test R5 proves both parts. The label can mislead a
reader.

**M5. An anonymous acknowledgement released T3.**
`normalizeAcknowledgement` accepted any object with `acknowledged: true`, even
with no name and no time. That is not a record of an engineer's decision. Fixed
in MA-1.2: a valid acknowledgement must set `acknowledged: true`, name a person
and give an ISO 8601 time. Tests T8 and T9.

### Low

**L1. `NO-CODE` is a known value that means "no cage code".** A caller must
not render it as a cage material. Documented in `docs/matching.md`.

**L2. The clearance convention applies to every parsed designation.** For a
base outside the standard series this is an assumption, not a fact.

**L3. `.env` holds a live database password in plain text.** `.gitignore`
covers `.env` and `.env.*`, and the file is not committed. Keep it that way.
Rotate the password if the file was shared. `.env.example` and
`docs/backend.md` contain placeholders only.

## 3. What was verified

### Provenance

| Kind of value | Source field | Provenance | Example |
| --- | --- | --- | --- |
| Written code | `suffix code in the designation` | `stated` | `2RS`, `C3`, `TN9` |
| Convention | the written basis text | `convention` | `OPEN`, `CN`, `NO-CODE` |
| Stated dimension | `stated on the record` | `stated` | `25 (stated)` |
| Designation dimension | `bore code 05 gives 25 mm` | derived | `25 (derived from the designation)` |
| Not stated | reason text | `unknown` | `not stated` |

- An explicit code never equals the convention value for the same attribute
  (`2RS` against `OPEN` is T3). Test P2.
- An explicit `CN` equals the convention `CN`, and the rows show the different
  origins. Test P3. This is a deliberate decision: `CN` and an omitted
  clearance code name the same clearance grade.
- An omitted cage code never equals a stated cage. Test P6.
- A stated bore that agrees with the designation is not rejected. Test P10.
- A stated bore that contradicts the designation is rejected. Tests A10, P9.
- No test found a T1 that was produced by a convention value against a
  different stated value.

### Real designations

Sources:

- SKF, deep groove ball bearing designation system:
  https://www.skf.com/us/products/rolling-bearings/ball-bearings/deep-groove-ball-bearings/designation-system
- SKF, basic bearing designation system:
  https://www.skf.com/group/products/rolling-bearings/principles-of-rolling-bearing-selection/general-bearing-knowledge/bearing-basics/basic-bearing-designation-system
- Schaeffler, TPI 165, deep groove ball bearings:
  https://www.schaeffler.com/remotemedien/media/_shared_media/08_media_library/01_publications/schaeffler_2/tpi/downloads_8/tpi_165_de_en.pdf
- NSK, bearing designation systems:
  https://www.nsk.com/content/dam/nsk-marketing/projects-completed/literature/service/bearing-designation-systems_bochure/en_bearing-designation-systems_bochure/preview-pdf_bearing-designation-systems_bochure_en/EN_Bearing_Designation_Systems_BD_03_2024_low-res.pdf
- NSK, rolling bearings catalogue (omitted clearance means normal clearance,
  `CM` for electric motors):
  https://www.nsk.com/content/dam/nsk/common/catalogs/ctrgPdf/bearings/e1103c_partc.pdf

Read correctly:

| Designation | Maker | Parser result |
| --- | --- | --- |
| `6205-2RS1` | SKF | base `6205`, seal `2RS1` |
| `6205-2RSH/C3` | SKF | seal `2RSH`, clearance `C3` |
| `6205-2RSL` | SKF | seal `2RSL` |
| `6319/C3` | SKF | base `6319`, clearance `C3` |
| `W 6008-2Z` | SKF | prefix `W`, base `W6008`, seal `2Z` |
| `NU 2212 ECP` | SKF | prefix `NU`, other `ECP` |
| `6205 DDU` | NSK | seal `DDU` |
| `6208 ZZ C3` | NSK | seal `ZZ`, clearance `C3` |
| `N 206` | NSK | prefix `N`, base `N206` |
| `2208-2RS` | NSK | seal `2RS`, self-aligning family |

Not read (recorded as limits, not guessed): `2RSR`, `2RZ`, `VV`, `CM`, `E1`,
joined suffixes, dot separators, the SKF `E2` prefix.

The engine does not state that `2RSR` equals `2RS`, that `DDU` equals `2RS`, or
that `CM` equals `CN`. It has no cross-reference record for any of them.

### Tiers

- T1: needs a parseable, unambiguous designation, every required attribute
  known and equal, and no dimension contradiction. Tests T4, P4, P7, P10.
- T2: needs a complete cross-reference record. An incomplete record is ignored
  with a warning and the candidate stays rejected. Test T6.
- T3: needs an acknowledgement marked `true`, with a person and a valid time,
  before it is ranked. Without it the candidate waits, unranked and hidden.
  Tests T3, T7, T8 and T9.
- T4: unranked and hidden, also when a T1 candidate is in the same result. Test
  T2.
- Ordering: T1 first, then T2, then acknowledged T3. Test T1.
- Unknown suffix, ambiguity, missing width, state dimension conflict and
  unknown-bore conflicts all keep the candidate out of T1.

## 4. Files changed in this audit

| File | Change | Reason |
| --- | --- | --- |
| `src/lib/matching/types.ts` | added `ValueProvenance` and `provenance` on known values | make stated and convention values distinguishable in code |
| `src/lib/matching/values.ts` | `known()` takes `provenance`, default `stated` | one place that builds known values |
| `src/lib/matching/conventions.ts` | `OPEN`, `CN`, `NO-CODE` are marked `convention` | the convention is no longer presented as text |
| `src/lib/matching/parser.ts` | split a known brand word joined to digits | `SKF6205-2RS` no longer becomes base `SKF6205` |
| `src/lib/matching/engine.ts` | provenance marks in rows, honest T1 message, acknowledgement needs a person and a time, version `MA-1.2` | stop the T1 overclaim and the anonymous T3 release |
| `tests/matching/audit.test.ts` | 39 tests | provenance, real designations, tier gates |
| `tests/matching/helpers.ts` | `partWithout` accepts overrides | fixtures for the audit tests |
| `package.json` | `test:matching:audit` | run the audit set |
| `docs/matching.md` | provenance, tests, limits, Git state | keep the documentation true |
| `docs/matching-audit.md` | this report | audit record |

No API route, schema, Prisma model or frontend file changed.

## 5. Tests added and results

| Command | Result |
| --- | --- |
| `npm run test:matching` | 20 tests, 20 pass |
| `npm run test:matching:heldout` | 20 tests, 20 pass, file unchanged since the freeze |
| `npm run test:matching:attributes` | 13 tests, 13 pass |
| `npm run test:matching:audit` | 39 tests, 39 pass |
| `npm run eval:matching` | 35 cases, 35 correct (T1 9, T2 1, T3 9, T4 9, rejected 7), 0 false positives, 0 false negatives |
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0, routes unchanged |

The audit set covers:

- P1 to P11: provenance of written codes, convention values, stated and
  derived dimensions, a staging of a wrong bore, and a brand token.
- R1 to R5: six SKF forms, two NSK forms, one prefix form, the joined-brand
  form, seven unsupported forms, the dotted `E2` prefix, and a sealed
  self-aligning bearing.
- T1 to T9: mixed-tier ordering, T4 hiding, the acknowledgement gate (including
  a bare `true`, a name without a time and a bad time), unknown suffixes,
  dimension contradiction and T2 evidence completeness.

The 35/35 evaluation count is not an accuracy claim. The set is small and the
labels come from the same rules.

## 6. Git

| Item | Value |
| --- | --- |
| Frozen commit | `83458baadb3f87fee472e9e6406573c3ce9eb55c`, preserved, not amended |
| Held-out blob | `46ab1464b77c0cda225eb221e8a1bf5f326eed5c`, the same as in the frozen commit |
| Remote | none, and none configured |
| Baseline | second commit that adds the full existing application and this review |

Before the baseline the repository tracked only 11 files, because `git init`
ran inside an existing project. The application folders were untracked, not
lost. The baseline commit adds them, adds `.gitignore` itself, and keeps the
frozen commit as the first commit. `.env` stays ignored. No file was reset,
deleted or rewritten.

## 7. Remaining limitations

1. A designation proves only the designation. T1 means "the stated attributes
   agree", not "the parts are interchangeable".
2. Convention values (`OPEN`, `CN`, `NO-CODE`) are assumptions of the
   designation system. A maker's standard cage is not identified.
3. Outer diameter and width need a stated catalogue value or a measurement.
4. Common maker-specific codes stay unread until the code tables grow
   (section 2, M1).
5. Only the bore is derived, and only for metric designations of the standard
   series. Inch and non-standard sizes must state the bore.
6. The dimension origin beyond stated or derived is not tracked.
7. The seal-position series list is short; families outside it report
   `not_applicable` even when the family has sealed variants.
8. Manufacturer-specific suffix codes that are in the table stay different
   codes; they reach T3 at most, never T1.
9. Cross-manufacturer T1 needs a human check.
10. No real cross-reference data exists in the repository. T2 is only as good
    as a record that a person supplies and reviews.
