import { z } from "zod";

/**
 * Server environment validation.
 *
 * Validation is lazy on purpose. Importing this module must not throw during
 * `next build`, because a build can run without database credentials.
 * Values are never logged or returned to a client.
 */

const postgresUrl = (name: string) =>
  z
    .string()
    .min(1, `${name} is not set.`)
    .refine(
      (value) =>
        value.startsWith("postgresql://") || value.startsWith("postgres://"),
      `${name} must start with postgresql:// or postgres://.`,
    );

const envSchema = z.object({
  /** Runtime connection. On Supabase this is the pooler URL. */
  DATABASE_URL: postgresUrl("DATABASE_URL"),
  /**
   * Migration connection. Prisma CLI uses it for schema changes. The app does
   * not need it at runtime, so it is optional here.
   */
  DIRECT_URL: postgresUrl("DIRECT_URL").optional(),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
});

export type ServerEnv = z.infer<typeof envSchema>;

export class EnvValidationError extends Error {
  constructor(fields: string[]) {
    super(
      `Invalid server environment. Check these variables: ${fields.join(", ")}. See .env.example for the expected format.`,
    );
    this.name = "EnvValidationError";
  }
}

let cached: ServerEnv | null = null;

export function getEnv(): ServerEnv {
  if (cached) return cached;

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const fields = Array.from(
      new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "env")),
    );
    throw new EnvValidationError(fields);
  }

  cached = parsed.data;
  return cached;
}
