// ═══════════════════════════════════════════════════════════════
// utils/state.js — Pipeline state persistence & crash recovery
// ═══════════════════════════════════════════════════════════════
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import log from "./logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATE_PATH = path.resolve(__dirname, "..", "pipeline_state.json");

// Default empty state
const EMPTY_STATE = Object.freeze({
  seedDomain: null,
  currentStage: 0,           // 0 = not started
  completedAt: null,

  // Stage 1 output
  lookalikesDomains: [],

  // Stage 2 output
  decisionMakers: [],

  // Stage 3 output
  enrichedContacts: [],

  // Stage 4 tracking
  emailsSent: [],
  emailsFailed: [],

  // Error diagnostics
  stageErrors: {
    stage1: [],
    stage2: [],
    stage3: [],
    stage4: [],
  },

  // Resume cursors — track last processed index per stage
  cursors: {
    stage2Index: 0,
    stage3Index: 0,
    stage4Index: 0,
  },
});

/**
 * Load existing pipeline state from disk (if present).
 * Returns a mutable clone so callers can modify freely.
 */
export function loadState() {
  try {
    if (fs.existsSync(STATE_PATH)) {
      const raw = fs.readFileSync(STATE_PATH, "utf-8");
      const parsed = JSON.parse(raw);
      log.info(`Loaded pipeline state from ${STATE_PATH}`);
      // Merge with defaults to handle schema evolution
      return { ...structuredClone(EMPTY_STATE), ...parsed };
    }
  } catch (err) {
    log.warn(`Corrupt state file — starting fresh. (${err.message})`);
  }
  return structuredClone(EMPTY_STATE);
}

/**
 * Persist current pipeline state to disk.
 * Called after every meaningful stage completion so we can resume.
 */
export function saveState(state) {
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2), "utf-8");
  log.debug("Pipeline state saved.");
}

/**
 * Wipe the state file (e.g. after a fully successful run).
 */
export function clearState() {
  if (fs.existsSync(STATE_PATH)) {
    fs.unlinkSync(STATE_PATH);
    log.info("Pipeline state file cleared.");
  }
}

/**
 * Check whether a cached state file exists and belongs to the
 * same seed domain.  Returns `true` if we can resume.
 */
export function canResume(domain) {
  try {
    if (!fs.existsSync(STATE_PATH)) return false;
    const raw = JSON.parse(fs.readFileSync(STATE_PATH, "utf-8"));
    return raw.seedDomain === domain && raw.currentStage > 0 && !raw.completedAt;
  } catch {
    return false;
  }
}

export default { loadState, saveState, clearState, canResume, STATE_PATH };
