import {
  extractionFieldLabels,
  extractionFields,
  type ExtractionField,
  type StoredExtractedData,
} from "../groq/schema.ts";

export type ValidationStatus = "VALID" | "WARNINGS" | "INVALID";

export type RowValidationResult = {
  errors: string[];
  warnings: string[];
  validationStatus: ValidationStatus;
  inferredFields: ExtractionField[];
};

const DESIGNATION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ./-]*$/;

function validDimension(value: number | null): boolean {
  return value === null || (Number.isInteger(value) && value >= 1 && value <= 5000);
}

/**
 * Server-side checks on one extracted row. These checks do not decide whether
 * a part fits a request; MA-1.2 stays separate. They only stop incomplete or
 * uncertain data from being stored without a holder's explicit review.
 */
export function validateExtractedRow(
  extracted: StoredExtractedData,
  extraWarnings: string[] = [],
): RowValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [...extraWarnings];
  const inferredFields: ExtractionField[] = [];

  for (const warning of extracted.aiWarnings) {
    if (!warnings.includes(warning)) warnings.push(warning);
  }

  // Designation
  const designation = extracted.designation?.trim() ?? "";
  if (!designation) {
    errors.push("Designation is missing. Enter the part designation before approval.");
  } else if (designation.length < 3) {
    errors.push("Designation needs at least 3 characters.");
  } else if (designation.length > 120) {
    errors.push("Designation can have at most 120 characters.");
  } else if (!DESIGNATION_PATTERN.test(designation)) {
    errors.push("Designation may use letters, numbers, spaces, dots, slashes and dashes only.");
  }

  // Manufacturer
  const manufacturer = extracted.manufacturer?.trim() ?? "";
  if (!manufacturer) {
    errors.push("Manufacturer is missing. Enter the manufacturer before approval.");
  } else if (manufacturer.length > 160) {
    errors.push("Manufacturer can have at most 160 characters.");
  }

  // Condition
  if (extracted.condition === null) {
    errors.push("Condition is missing. Choose NEW, USED or REFURBISHED before approval.");
  }

  // Quantity
  if (extracted.quantity === null) {
    errors.push("Quantity is missing. Enter a whole number before approval.");
  } else if (
    !Number.isInteger(extracted.quantity) ||
    extracted.quantity < 0 ||
    extracted.quantity > 1_000_000
  ) {
    errors.push("Quantity must be a whole number from 0 to 1000000.");
  } else if (extracted.quantity === 0) {
    warnings.push(
      "Quantity is zero. The record will be saved but MA-1.2 cannot use it as available stock.",
    );
  }

  // Description
  const description = extracted.partDescription?.trim() ?? "";
  if (!description) {
    warnings.push("Part description is missing. The original raw row is still kept.");
  } else if (description.length > 2000) {
    errors.push(
      "Part description is longer than 2000 characters. Shorten it before approval; the raw row stays unchanged.",
    );
  }

  // Dimensions
  if (!validDimension(extracted.boreMm)) {
    errors.push("Bore must be a whole number from 1 to 5000 mm, or empty.");
  }
  if (!validDimension(extracted.outerDiameterMm)) {
    errors.push("Outer diameter must be a whole number from 1 to 5000 mm, or empty.");
  }
  if (!validDimension(extracted.widthMm)) {
    errors.push("Width must be a whole number from 1 to 5000 mm, or empty.");
  }
  if (
    extracted.boreMm === null &&
    extracted.outerDiameterMm === null &&
    extracted.widthMm === null
  ) {
    warnings.push(
      "No boundary dimensions were extracted. MA-1.2 will treat them as unstated and may leave this record unverified.",
    );
  }

  // Provenance: any non-null value marked inferred needs an explicit human confirmation.
  for (const field of extractionFields) {
    const value = extracted[field];
    if (value === null || value === undefined) continue;
    if (extracted.fieldBasis[field] === "inferred") {
      inferredFields.push(field);
      warnings.push(
        `${extractionFieldLabels[field]} was inferred by AI. Confirm it or edit it before approval.`,
      );
    }
  }

  if (extracted.confidence < 0.7) {
    warnings.push(
      `Overall extraction confidence is ${Math.round(extracted.confidence * 100)}%. Check the fields carefully.`,
    );
  }
  for (const field of extractionFields) {
    const score = extracted.fieldConfidence[field];
    const value = extracted[field];
    if (value !== null && typeof score === "number" && score < 0.5) {
      warnings.push(
        `Low confidence (${Math.round(score * 100)}%) for ${extractionFieldLabels[field]}.`,
      );
    }
  }

  const uniqueWarnings = Array.from(new Set(warnings));
  const uniqueErrors = Array.from(new Set(errors));

  return {
    errors: uniqueErrors,
    warnings: uniqueWarnings,
    validationStatus:
      uniqueErrors.length > 0 ? "INVALID" : uniqueWarnings.length > 0 ? "WARNINGS" : "VALID",
    inferredFields: Array.from(new Set(inferredFields)),
  };
}
