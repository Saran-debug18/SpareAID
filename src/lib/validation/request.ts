import { RequestStatus, RequestUrgency } from "@prisma/client";
import { z } from "zod";
import { designationSchema, dimensionMmSchema, paginationSchema } from "./common";

/** Body for POST /api/requests. */
export const spareRequestCreateSchema = z
  .object({
    designation: designationSchema,
    manufacturer: z.string().trim().max(160).optional(),
    /** Optional boundary dimensions. Without them a candidate cannot reach T1. */
    boreMm: dimensionMmSchema,
    outerDiameterMm: dimensionMmSchema,
    widthMm: dimensionMmSchema,
    quantity: z.coerce
      .number({ invalid_type_error: "Enter a whole number." })
      .int("Quantity must be a whole number.")
      .min(1, "Quantity must be 1 or more.")
      .max(100_000, "Quantity is too large."),
    urgency: z.nativeEnum(RequestUrgency),
    machineLine: z.string().trim().max(160).optional(),
    notes: z.string().trim().max(2000).optional(),
    neededBy: z.coerce.date().optional(),
    /**
     * Authentication is not implemented. The requester is resolved by email.
     * Replace this with the authenticated session before production use.
     */
    requesterEmail: z
      .string()
      .trim()
      .email("Enter a valid requester email.")
      .max(320)
      .transform((value) => value.toLowerCase()),
    requesterName: z.string().trim().min(1).max(160).optional(),
  })
  .strict();

/** Query for GET /api/requests. */
export const requestQuerySchema = paginationSchema.extend({
  status: z.nativeEnum(RequestStatus).optional(),
  urgency: z.nativeEnum(RequestUrgency).optional(),
  designation: z.string().trim().min(1).max(120).optional(),
  requesterEmail: z
    .string()
    .trim()
    .email("Enter a valid requester email.")
    .max(320)
    .transform((value) => value.toLowerCase())
    .optional(),
});

export type SpareRequestCreateInput = z.infer<typeof spareRequestCreateSchema>;
export type RequestQuery = z.infer<typeof requestQuerySchema>;
