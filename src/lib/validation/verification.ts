import { z } from "zod";

export const verificationIdParamsSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, "Verification id is required.")
    .max(64, "Verification id is too long.")
    .regex(
      /^[A-Za-z0-9_-]+$/,
      "Verification id may contain only letters, digits, dashes or underscores.",
    ),
});

export const verificationResponseCreateSchema = z
  .object({
    outcome: z.enum([
      "CONFIRMED",
      "PARTIALLY_AVAILABLE",
      "UNAVAILABLE",
      "NEEDS_CLARIFICATION",
    ]),
    confirmedDesignation: z
      .string()
      .trim()
      .max(120, "Part designation must be 120 characters or fewer.")
      .optional(),
    confirmedQuantity: z
      .number()
      .int("Quantity must be a whole number.")
      .min(0, "Quantity cannot be negative.")
      .max(100_000, "Quantity cannot exceed 100,000 pcs.")
      .optional()
      .nullable(),
    confirmedCondition: z
      .enum(["NEW", "USED", "REFURBISHED", "DAMAGED", "UNKNOWN"])
      .optional()
      .nullable(),
    note: z
      .string()
      .trim()
      .max(500, "Notes must be 500 characters or fewer.")
      .optional()
      .nullable(),
  })
  .strict();

export const verificationMessageCreateSchema = z
  .object({
    content: z
      .string()
      .trim()
      .min(1, "Message content cannot be empty.")
      .max(1000, "Message content must be 1,000 characters or fewer."),
  })
  .strict();

export type VerificationResponseCreateInput = z.infer<
  typeof verificationResponseCreateSchema
>;
export type VerificationMessageCreateInput = z.infer<
  typeof verificationMessageCreateSchema
>;
