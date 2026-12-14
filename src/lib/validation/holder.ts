import { z } from "zod";
import { codeSchema } from "./common";

/**
 * Body for holder registration.
 *
 * No holder endpoint exists in this milestone. The schema is here so the
 * registration route can reuse it, and so the expected shape is documented and
 * type-checked.
 */
export const holderRegistrationSchema = z
  .object({
    code: codeSchema
      .regex(
        /^[A-Za-z]{2}-\d{4}$/,
        "Use the holder code format AA-0000, for example DE-0722.",
      )
      .transform((value) => value.toUpperCase()),
    name: z.string().trim().min(2, "Enter the holder name.").max(160),
    contactName: z.string().trim().max(120).optional(),
    contactEmail: z
      .string()
      .trim()
      .email("Enter a valid email address.")
      .max(320)
      .transform((value) => value.toLowerCase())
      .optional(),
    phone: z
      .string()
      .trim()
      .regex(/^[+0-9][0-9 ()-]{5,39}$/, "Enter a valid phone number.")
      .optional(),
    area: z.string().trim().max(160).optional(),
    city: z.string().trim().max(120).optional(),
    country: z
      .string()
      .trim()
      .length(2, "Use the two-letter country code, for example DE.")
      .transform((value) => value.toUpperCase())
      .optional(),
    latitude: z.coerce
      .number()
      .min(-90, "Latitude must be between -90 and 90.")
      .max(90, "Latitude must be between -90 and 90.")
      .optional(),
    longitude: z.coerce
      .number()
      .min(-180, "Longitude must be between -180 and 180.")
      .max(180, "Longitude must be between -180 and 180.")
      .optional(),
    notes: z.string().trim().max(2000, "Notes can have at most 2000 characters.").optional(),
  })
  .strict();

export type HolderRegistrationInput = z.infer<typeof holderRegistrationSchema>;
