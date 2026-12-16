import { z } from "zod";
import { partConditions } from "../groq/schema.ts";

const MAX_TEXT = {
  partDescription: 4000,
  manufacturer: 160,
  designation: 120,
  manufacturerPartNumber: 120,
  category: 80,
  unit: 20,
  binLocation: 60,
  additionalSpecifications: 2000,
} as const;

function optionalText(max: number) {
  return z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().trim().max(max).nullable().optional(),
  );
}

const optionalDimension = z.preprocess(
  (value) => (value === "" || value === undefined ? undefined : value),
  z.number().int().min(1).max(5000).nullable().optional(),
);

const optionalQuantity = z.number().int().min(0).max(1_000_000).nullable().optional();

/**
 * Body for PATCH /api/inventory/imports/[id]/rows/[rowId].
 *
 * Only extracted fields can be changed. Confidence, provenance, review status
 * and inventory references are managed by the server.
 */
export const importRowEditSchema = z
  .object({
    partDescription: optionalText(MAX_TEXT.partDescription),
    manufacturer: optionalText(MAX_TEXT.manufacturer),
    designation: optionalText(MAX_TEXT.designation),
    manufacturerPartNumber: optionalText(MAX_TEXT.manufacturerPartNumber),
    category: optionalText(MAX_TEXT.category),
    quantity: optionalQuantity,
    unit: optionalText(MAX_TEXT.unit),
    condition: z.enum(partConditions).nullable().optional(),
    boreMm: optionalDimension,
    outerDiameterMm: optionalDimension,
    widthMm: optionalDimension,
    binLocation: optionalText(MAX_TEXT.binLocation),
    additionalSpecifications: optionalText(MAX_TEXT.additionalSpecifications),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Send at least one field to change.",
  });

export const importApproveSchema = z
  .object({
    confirmInferred: z.boolean().optional(),
  })
  .strict();

export const importRejectSchema = z
  .object({
    reason: z
      .preprocess(
        (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
        z.string().trim().max(500).optional(),
      ),
  })
  .strict();

export type ImportRowEditInput = z.infer<typeof importRowEditSchema>;
export type ImportApproveInput = z.infer<typeof importApproveSchema>;
export type ImportRejectInput = z.infer<typeof importRejectSchema>;
