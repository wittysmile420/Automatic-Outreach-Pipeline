// ═══════════════════════════════════════════════════════════════
// utils/logger.js — Centralised logging with file + stdout output
// ═══════════════════════════════════════════════════════════════
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pc from "picocolors";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOG_DIR = path.resolve(__dirname, "..", "logs");
const ERROR_LOG = path.join(LOG_DIR, "error.log");
const ACTIVITY_LOG = path.join(LOG_DIR, "activity.log");

/* Ensure the logs/ directory exists on first import */
if (!fs.existsSync(LOG_DIR)) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
}

// ── Helpers ──────────────────────────────────────────────────
function ts() {
  return new Date().toISOString();
}

function appendToFile(filepath, line) {
  fs.appendFileSync(filepath, line + "\n", "utf-8");
}

// ── Public API ───────────────────────────────────────────────

/**
 * Informational progress messages → stdout + activity log
 */
export function info(msg) {
  const line = `[${ts()}] ℹ  ${msg}`;
  console.log(pc.cyan(line));
  appendToFile(ACTIVITY_LOG, line);
}

/**
 * Success markers → stdout + activity log
 */
export function success(msg) {
  const line = `[${ts()}] ✔  ${msg}`;
  console.log(pc.green(line));
  appendToFile(ACTIVITY_LOG, line);
}

/**
 * Non-fatal warnings → stdout + error log
 */
export function warn(msg) {
  const line = `[${ts()}] ⚠  ${msg}`;
  console.warn(pc.yellow(line));
  appendToFile(ERROR_LOG, line);
}

/**
 * Errors → stderr + error log
 */
export function error(msg, err) {
  const detail = err instanceof Error ? err.stack || err.message : String(err ?? "");
  const line = `[${ts()}] ✖  ${msg} ${detail}`;
  console.error(pc.red(line));
  appendToFile(ERROR_LOG, line);
}

/**
 * Stage banners (visual separation in the terminal)
 */
export function stage(number, title) {
  const banner = `\n${"═".repeat(60)}\n  STAGE ${number}: ${title}\n${"═".repeat(60)}`;
  console.log(pc.bold(pc.magenta(banner)));
  appendToFile(ACTIVITY_LOG, `[${ts()}] ── STAGE ${number}: ${title} ──`);
}

/**
 * Dim debug trace — only shown when DEBUG env is set
 */
export function debug(msg) {
  if (process.env.DEBUG) {
    const line = `[${ts()}] 🐛 ${msg}`;
    console.log(pc.dim(line));
    appendToFile(ACTIVITY_LOG, line);
  }
}

export default { info, success, warn, error, stage, debug };
