import { z } from "zod";

/**
 * Validation for the match endpoints.
 *
 * A request id is a cuid, so it is letters, digits, underscore or dash. Reject
 * anything else with 422 before the database is touched. A well-formed id that
 * does not exist gives 404.
 */
export const requestIdParamsSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, "A request id is required.")
    .max(64, "A request id can have at most 64 characters.")
    .regex(
      /^[A-Za-z0-9_-]+$/,
      "Use a request id with letters, digits, dashes or underscores only.",
    ),
});

/** Query for GET /api/requests/[id]/matches. Unknown keys are ignored. */
export const matchQuerySchema = z.object({
  staleAfterDays: z.coerce.number().int().min(1).max(3650).default(90),
});

/**
 * Body for POST /api/requests/[id]/matches.
 *
 * The post is the engineer's explicit acknowledgement of the T3 differences.
 * There is no authentication in this milestone, so the server records the
 * request's requester email as the acknowledging engineer.
 */
export const matchAcknowledgementSchema = z
  .object({
    acknowledged: z.literal(true, {
      errorMap: () => ({ message: "Set acknowledged to true to accept T3 differences." }),
    }),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export type MatchAcknowledgementInput = z.infer<typeof matchAcknowledgementSchema>;
