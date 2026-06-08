// ═══════════════════════════════════════════════════════════════
// config.js — Centralised configuration loaded once at startup
// ═══════════════════════════════════════════════════════════════
import "dotenv/config";
import { z } from "zod";

/* ── Schema: fail fast if .env is misconfigured ─────────────── */
const envSchema = z.object({
  OCEAN_IO_API_KEY:   z.string().min(1, "OCEAN_IO_API_KEY is required"),
  PROSPEO_API_KEY:    z.string().min(1, "PROSPEO_API_KEY is required"),
  BREVO_API_KEY:      z.string().min(1, "BREVO_API_KEY is required"),
  SENDER_EMAIL:       z.string().email("SENDER_EMAIL must be a valid email"),
  SENDER_NAME:        z.string().min(1, "SENDER_NAME is required"),
  GLOBAL_TIMEOUT_MS:    z.coerce.number().int().positive().default(10_000),
  MAX_RETRY_ATTEMPTS:   z.coerce.number().int().positive().default(3),
  RATE_LIMIT_RPS:       z.coerce.number().int().positive().default(5),
  CONCURRENCY_LIMIT:    z.coerce.number().int().positive().default(10),
  // Stage 1: cap Ocean.io pagination and items per page
  OCEAN_MAX_PAGES:      z.coerce.number().int().positive().default(1),
  OCEAN_LIMIT_PER_PAGE: z.coerce.number().int().positive().default(15),
  // Stage 2: cap how many Prospeo domain searches to run per pipeline execution
  MAX_DOMAINS_STAGE2:   z.coerce.number().int().positive().default(5),
  // Stage 2: cap how many employees to extract per domain found
  MAX_CONTACTS_PER_DOMAIN: z.coerce.number().int().positive().default(5),
  // Stage 3: cap how many total emails to resolve per pipeline run
  MAX_EMAILS_STAGE3:    z.coerce.number().int().positive().default(15),
  // Stage 2 & 3: milliseconds to pause between sequential Prospeo API calls
  STAGE2_PAUSE_MS:      z.coerce.number().int().positive().default(5000),
  STAGE3_PAUSE_MS:      z.coerce.number().int().positive().default(5000),
});

/**
 * Parse and validate environment variables.
 * Throws a descriptive ZodError on first launch if anything is missing.
 */
export function loadConfig() {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const formatted = result.error.issues
      .map((i) => `  • ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(
      `\n❌  Environment validation failed:\n${formatted}\n\n` +
        `Copy .env.example → .env and fill in real values.\n`
    );
  }

  return Object.freeze(result.data);
}
