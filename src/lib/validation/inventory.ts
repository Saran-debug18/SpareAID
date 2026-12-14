import { PartCondition } from "@prisma/client";
import { z } from "zod";
import {
  codeSchema,
  designationSchema,
  dimensionMmSchema,
  idSchema,
  paginationSchema,
} from "./common";

const quantitySchema = z.coerce
  .number({ invalid_type_error: "Enter a whole number." })
  .int("Quantity must be a whole number.")
  .min(0, "Quantity cannot be negative.")
  .max(1_000_000, "Quantity is too large.");

/** Body for POST /api/inventory. */
export const inventoryCreateSchema = z
  .object({
    holderId: idSchema.optional(),
    holderCode: codeSchema.optional(),
    designation: designationSchema,
    manufacturer: z.string().trim().min(1, "Enter the manufacturer.").max(160),
    /** Optional boundary dimensions. Unstated values stay NULL. */
    boreMm: dimensionMmSchema,
    outerDiameterMm: dimensionMmSchema,
    widthMm: dimensionMmSchema,
    manufacturerPartNumber: z.string().trim().max(120).optional(),
    description: z.string().trim().max(2000).optional(),
    condition: z.nativeEnum(PartCondition).default(PartCondition.NEW),
    binLocation: z.string().trim().max(60).optional(),
    recordedQuantity: quantitySchema.default(0),
    confirmedQuantity: quantitySchema.default(0),
    reservedQuantity: quantitySchema.default(0),
    lastVerifiedAt: z.coerce
      .date()
      .refine((value) => value.getTime() <= Date.now(), {
        message: "The last verification date cannot be in the future.",
      })
      .optional(),
    lastVerifiedBy: z.string().trim().max(120).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.holderId && !value.holderCode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["holderId"],
        message: "Send holderId or holderCode.",
      });
    }
    if (value.reservedQuantity > value.confirmedQuantity) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reservedQuantity"],
        message: "Reserved quantity cannot be more than confirmed quantity.",
      });
    }
  });

/** Query for GET /api/inventory. Unknown query keys are ignored. */
export const inventoryQuerySchema = paginationSchema.extend({
  holderId: idSchema.optional(),
  holderCode: codeSchema.optional(),
  designation: z.string().trim().min(1).max(120).optional(),
  needsCheck: z.enum(["true", "false"]).optional(),
  staleAfterDays: z.coerce.number().int().min(1).max(3650).default(90),
});

export type InventoryCreateInput = z.infer<typeof inventoryCreateSchema>;
export type InventoryQuery = z.infer<typeof inventoryQuerySchema>;
