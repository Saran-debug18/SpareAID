import { ReservationStatus } from "@prisma/client";
import { z } from "zod";
import { idSchema, paginationSchema } from "./common.ts";

/**
 * Validation schemas for the reservation endpoints.
 *
 * Caller identity (engineerId, holderId, role) is always derived from the
 * authenticated Supabase Auth session and database relations, never from the
 * request body. Strict schemas reject unexpected identity or lifecycle fields.
 */

export const reservationIdParamsSchema = z.object({
  id: idSchema,
});

export const reservationCreateSchema = z
  .object({
    requestId: idSchema,
    inventoryItemId: idSchema,
    quantity: z.coerce
      .number({ invalid_type_error: "Enter a whole number." })
      .int("Quantity must be a whole number.")
      .min(1, "Reservation quantity must be at least 1.")
      .max(1_000_000, "Quantity is too large."),
    idempotencyKey: z
      .string()
      .trim()
      .min(1, "Idempotency key cannot be empty.")
      .max(128, "Idempotency key can have at most 128 characters.")
      .regex(
        /^[A-Za-z0-9_.:-]+$/,
        "Idempotency key may contain letters, digits, dots, colons, dashes, or underscores only.",
      )
      .optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const reservationActionSchema = z
  .object({
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const reservationQuerySchema = paginationSchema.extend({
  status: z.nativeEnum(ReservationStatus).optional(),
  requestId: idSchema.optional(),
  inventoryItemId: idSchema.optional(),
  holderId: idSchema.optional(),
  engineerId: idSchema.optional(),
});

export type ReservationCreateInput = z.infer<typeof reservationCreateSchema>;
export type ReservationActionInput = z.infer<typeof reservationActionSchema>;
export type ReservationQuery = z.infer<typeof reservationQuerySchema>;
