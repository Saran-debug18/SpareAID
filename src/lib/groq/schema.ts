import { z } from "zod";

/**
 * Strict server-side schema for Groq extraction responses.
 *
 * The model may only return values that the row supports. Every field has a
 * provenance marker: "stated", "inferred" or "unknown". A null value must be
 * marked "unknown"; a non-null value must be marked "stated" or "inferred".
 * Any extra key or malformed value rejects the whole response.
 */

export const extractionFields = [
  "partDescription",
  "manufacturer",
  "designation",
  "manufacturerPartNumber",
  "category",
  "quantity",
  "unit",
  "condition",
  "boreMm",
  "outerDiameterMm",
  "widthMm",
  "binLocation",
  "additionalSpecifications",
] as const;

export type ExtractionField = (typeof extractionFields)[number];

export const extractionFieldLabels: Record<ExtractionField, string> = {
  partDescription: "Part description",
  manufacturer: "Manufacturer",
  designation: "Designation",
  manufacturerPartNumber: "Manufacturer part number",
  category: "Category",
  quantity: "Quantity",
  unit: "Unit",
  condition: "Condition",
  boreMm: "Bore (mm)",
  outerDiameterMm: "Outer diameter (mm)",
  widthMm: "Width (mm)",
  binLocation: "Bin location",
  additionalSpecifications: "Additional specifications",
};

export const aiBasisValues = ["stated", "inferred", "unknown"] as const;
export const storedBasisValues = ["stated", "inferred", "unknown", "human"] as const;

export type AiBasis = (typeof aiBasisValues)[number];
export type StoredBasis = (typeof storedBasisValues)[number];

export const partConditions = ["NEW", "USED", "REFURBISHED"] as const;
export type ExtractCondition = (typeof partConditions)[number];

const aiBasisSchema = z.enum(aiBasisValues);
const storedBasisSchema = z.enum(storedBasisValues);

function nullableText(max: number) {
  return z
    .string()
    .trim()
    .min(1, "Use null for an unknown value.")
    .max(max)
    .nullable();
}

const quantitySchema = z
  .number({ invalid_type_error: "Quantity must be a number or null." })
  .int("Quantity must be a whole number.")
  .min(0)
  .max(1_000_000)
  .nullable();

const dimensionSchema = z
  .number({ invalid_type_error: "A dimension must be a number or null." })
  .int("A dimension must be a whole number of millimetres.")
  .min(1)
  .max(5000)
  .nullable();

const conditionSchema = z.enum(partConditions).nullable();

const fieldBasisShape = {
  partDescription: aiBasisSchema,
  manufacturer: aiBasisSchema,
  designation: aiBasisSchema,
  manufacturerPartNumber: aiBasisSchema,
  category: aiBasisSchema,
  quantity: aiBasisSchema,
  unit: aiBasisSchema,
  condition: aiBasisSchema,
  boreMm: aiBasisSchema,
  outerDiameterMm: aiBasisSchema,
  widthMm: aiBasisSchema,
  binLocation: aiBasisSchema,
  additionalSpecifications: aiBasisSchema,
} as const;

const fieldConfidenceShape = Object.fromEntries(
  extractionFields.map((field) => [field, z.number().min(0).max(1).optional()]),
) as Record<ExtractionField, z.ZodOptional<z.ZodNumber>>;

function addBasisIssues(
  row: Record<string, unknown>,
  basis: Record<string, string>,
  ctx: z.RefinementCtx,
) {
  for (const field of extractionFields) {
    const value = row[field];
    const mark = basis[field];
    const isNull = value === null || value === undefined;
    if (isNull && mark !== "unknown") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["fieldBasis", field],
        message: "A null value must have fieldBasis \"unknown\".",
      });
    }
    if (!isNull && mark === "unknown") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["fieldBasis", field],
        message: "A non-null value cannot have fieldBasis \"unknown\".",
      });
    }
  }
}

export const groqExtractionRowSchema = z
  .object({
    rowId: z.string().trim().min(1).max(80),
    partDescription: nullableText(4000),
    manufacturer: nullableText(160),
    designation: nullableText(120),
    manufacturerPartNumber: nullableText(120),
    category: nullableText(80),
    quantity: quantitySchema,
    unit: nullableText(20),
    condition: conditionSchema,
    boreMm: dimensionSchema,
    outerDiameterMm: dimensionSchema,
    widthMm: dimensionSchema,
    binLocation: nullableText(60),
    additionalSpecifications: nullableText(2000),
    fieldBasis: z.object(fieldBasisShape).strict(),
    confidence: z.number().min(0).max(1),
    fieldConfidence: z.object(fieldConfidenceShape).partial().strict().optional(),
    warnings: z
      .array(z.string().trim().min(1).max(300))
      .max(20),
  })
  .strict()
  .superRefine((row, ctx) => {
    addBasisIssues(row, row.fieldBasis, ctx);
  });

export const groqExtractionResponseSchema = z
  .object({
    rows: z.array(groqExtractionRowSchema).min(1).max(50),
  })
  .strict();

export type GroqExtractedRow = z.infer<typeof groqExtractionRowSchema>;

/** Stored extracted data. Adds human-confirmed provenance after an edit. */
const storedExtractedShape = {
  partDescription: nullableText(4000),
  manufacturer: nullableText(160),
  designation: nullableText(120),
  manufacturerPartNumber: nullableText(120),
  category: nullableText(80),
  quantity: quantitySchema,
  unit: nullableText(20),
  condition: conditionSchema,
  boreMm: dimensionSchema,
  outerDiameterMm: dimensionSchema,
  widthMm: dimensionSchema,
  binLocation: nullableText(60),
  additionalSpecifications: nullableText(2000),
  fieldBasis: z
    .object(
      Object.fromEntries(
        extractionFields.map((field) => [field, storedBasisSchema]),
      ) as Record<ExtractionField, typeof storedBasisSchema>,
    )
    .strict(),
  aiFieldBasis: z.object(fieldBasisShape).strict(),
  confidence: z.number().min(0).max(1),
  fieldConfidence: z.object(fieldConfidenceShape).partial().strict(),
  aiWarnings: z.array(z.string().trim().min(1).max(300)).max(20),
  editedFields: z.array(z.enum(extractionFields)).max(extractionFields.length),
  editedAt: z.string().optional(),
  groqModel: z.string().max(120).optional(),
};

export const storedExtractedSchema = z
  .object(storedExtractedShape)
  .strict()
  .superRefine((row, ctx) => {
    for (const field of extractionFields) {
      const value = row[field];
      const mark = row.fieldBasis[field];
      const isNull = value === null || value === undefined;
      if (isNull && mark !== "unknown" && mark !== "human") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["fieldBasis", field],
          message: "A null value must have fieldBasis \"unknown\".",
        });
      }
      if (!isNull && mark === "unknown") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["fieldBasis", field],
          message: "A non-null value cannot have fieldBasis \"unknown\".",
        });
      }
    }
  });

export type StoredExtractedData = z.infer<typeof storedExtractedSchema>;

export const storedExtractedObjectSchema = storedExtractedSchema;

export function storedFromGroqRow(
  row: GroqExtractedRow,
  groqModel: string,
): StoredExtractedData {
  return {
    partDescription: row.partDescription,
    manufacturer: row.manufacturer,
    designation: row.designation,
    manufacturerPartNumber: row.manufacturerPartNumber,
    category: row.category,
    quantity: row.quantity,
    unit: row.unit,
    condition: row.condition,
    boreMm: row.boreMm,
    outerDiameterMm: row.outerDiameterMm,
    widthMm: row.widthMm,
    binLocation: row.binLocation,
    additionalSpecifications: row.additionalSpecifications,
    fieldBasis: { ...row.fieldBasis },
    aiFieldBasis: { ...row.fieldBasis },
    confidence: row.confidence,
    fieldConfidence: { ...(row.fieldConfidence ?? {}) },
    aiWarnings: [...row.warnings],
    editedFields: [],
    groqModel,
  };
}

/** Parse stored JSON defensively. Returns null when it cannot be trusted. */
export function parseStoredExtractedData(
  value: unknown,
): StoredExtractedData | null {
  const parsed = storedExtractedSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
