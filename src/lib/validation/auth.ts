import { UserRole } from "@prisma/client";
import { z } from "zod";

const emailSchema = z
  .string()
  .trim()
  .min(1, "Enter your email address.")
  .max(320, "The email address is too long.")
  .email("Enter a valid email address.")
  .transform((value) => value.toLowerCase());

/** Password rules: Supabase Auth stores the password, never our database. */
export const passwordSchema = z
  .string()
  .min(8, "The password needs at least 8 characters.")
  .max(72, "The password can have at most 72 characters.")
  .refine((value) => /[A-Za-z]/.test(value) && /[0-9]/.test(value), {
    message: "Use at least one letter and one number.",
  });

export const registerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Enter your name (2 characters or more).")
      .max(160, "The name can have at most 160 characters."),
    email: emailSchema,
    password: passwordSchema,
  })
  .strict();

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1, "Enter your password.").max(72),
  })
  .strict();

/**
 * Administrative account assignment. The role and holder are set by an admin,
 * never by the user. A HOLDER role requires a holder code.
 */
export const adminUserAssignSchema = z
  .object({
    email: emailSchema,
    role: z.nativeEnum(UserRole),
    holderCode: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2}-\d{4}$/, "Use the holder code format AA-0000.")
      .transform((value) => value.toUpperCase())
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.role === UserRole.HOLDER && !value.holderCode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["holderCode"],
        message: "A HOLDER account needs a holder code.",
      });
    }
    if (value.role !== UserRole.HOLDER && value.holderCode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["holderCode"],
        message: "Only a HOLDER account can be linked to a holder.",
      });
    }
  });

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type AdminUserAssignInput = z.infer<typeof adminUserAssignSchema>;
