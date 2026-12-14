/**
 * SpareAid deterministic bearing matching engine.
 *
 * Pure TypeScript. No Prisma, no Next.js, no API route, no network call.
 *
 *   parseBearingDesignation("6205-2RS")  -> attributes and canonical identity
 *   matchRequest(request, candidates)    -> T1 to T4 candidates
 */
export * from "./types.ts";
export { parseBearingDesignation, canonicalizeDesignation } from "./parser.ts";
export type { ParseOptions } from "./parser.ts";
export { matchRequest, MatchingInputError, RULE_SET_VERSION } from "./engine.ts";
export { boreFromDesignation, resolveDimension } from "./dimensions.ts";
export type {
  DimensionField,
  DimensionSource,
  ResolvedDimension,
} from "./dimensions.ts";
export { isRadialBallBearing } from "./conventions.ts";
export {
  crossReferenceIssues,
  findCrossReference,
  isUsableCrossReference,
} from "./evidence.ts";
export {
  describeValue,
  isKnown,
  known,
  notApplicable,
  unknown,
} from "./values.ts";
