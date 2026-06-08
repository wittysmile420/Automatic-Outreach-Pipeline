// ═══════════════════════════════════════════════════════════════
// utils/limiter.js — Token-bucket rate limiter + exponential
// backoff with jitter for resilient HTTP request execution
// ═══════════════════════════════════════════════════════════════
import axios from "axios";
import log from "./logger.js";

// ── Token Bucket ─────────────────────────────────────────────

class TokenBucket {
  /**
   * @param {number} rps   – max requests per second
   */
  constructor(rps) {
    this.capacity = rps;
    this.tokens = rps;
    this.lastRefill = Date.now();
    this.refillRate = rps;              // tokens added per second
  }

  /** Refill tokens based on elapsed time */
  _refill() {
    const now = Date.now();
    const elapsed = (now - this.lastRefill) / 1000;
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillRate);
    this.lastRefill = now;
  }

  /** Wait until a token is available, then consume one */
  async acquire() {
    this._refill();
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return;
    }
    // Calculate wait time for next token
    const waitMs = ((1 - this.tokens) / this.refillRate) * 1000;
    await sleep(waitMs);
    this._refill();
    this.tokens -= 1;
  }
}

// ── Helpers ──────────────────────────────────────────────────

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Exponential backoff with full jitter
 * Base 1 s → 2 s → 4 s → … capped at 30 s, plus random 0–1 s
 */
function backoffMs(attempt) {
  const base = Math.min(30_000, 1000 * 2 ** attempt);
  const jitter = Math.random() * 1000;
  return base + jitter;
}

// ── Singleton bucket (configured once from config) ──────────

let _bucket = null;

/**
 * Initialise the global rate limiter.  Call once at startup.
 * @param {{ RATE_LIMIT_RPS: number, GLOBAL_TIMEOUT_MS: number, MAX_RETRY_ATTEMPTS: number }} cfg
 */
export function initLimiter(cfg) {
  _bucket = new TokenBucket(cfg.RATE_LIMIT_RPS);
  _limiterCfg = cfg;
}

let _limiterCfg = {
  GLOBAL_TIMEOUT_MS: 10_000,
  MAX_RETRY_ATTEMPTS: 3,
};

// ── Concurrency Semaphore ────────────────────────────────────

class Semaphore {
  constructor(max) {
    this.max = max;
    this.active = 0;
    this._queue = [];
  }

  async acquire() {
    if (this.active < this.max) {
      this.active++;
      return;
    }
    return new Promise((resolve) => {
      this._queue.push(() => {
        this.active++;
        resolve();
      });
    });
  }

  release() {
    this.active--;
    if (this._queue.length > 0) {
      const next = this._queue.shift();
      next();
    }
  }
}

let _semaphore = null;

/**
 * Initialise the global concurrency semaphore.
 * @param {number} limit
 */
export function initConcurrency(limit) {
  _semaphore = new Semaphore(limit);
}

// ── Public: Resilient Request Executor ───────────────────────

/**
 * Execute an HTTP request with rate limiting, concurrency control,
 * and automatic exponential-backoff retries on transient errors.
 *
 * @param {import("axios").AxiosRequestConfig} axiosCfg
 * @param {string} [label]  – human-readable label for logging
 * @returns {Promise<import("axios").AxiosResponse>}
 */
export async function throttledRequest(axiosCfg, label = "request") {
  const maxRetries = _limiterCfg.MAX_RETRY_ATTEMPTS;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    // Rate-limit gate
    if (_bucket) await _bucket.acquire();

    // Concurrency gate
    if (_semaphore) await _semaphore.acquire();

    try {
      const res = await axios({
        timeout: _limiterCfg.GLOBAL_TIMEOUT_MS,
        ...axiosCfg,
      });

      log.debug(`${label} → ${res.status}`);
      return res;
    } catch (err) {
      const status = err.response?.status;
      const isRetryable =
        status === 429 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        err.code === "ECONNRESET" ||
        err.code === "ETIMEDOUT" ||
        err.code === "ECONNABORTED";

      if (isRetryable && attempt < maxRetries) {
        const delay = backoffMs(attempt);
        log.warn(
          `${label} — retryable error (${status || err.code}). ` +
            `Retrying in ${(delay / 1000).toFixed(1)}s (attempt ${attempt + 1}/${maxRetries})…`
        );
        await sleep(delay);
        continue;
      }

      // Non-retryable or exhausted retries
      throw err;
    } finally {
      if (_semaphore) _semaphore.release();
    }
  }
}

// ── Public: Parallel map with concurrency + fault isolation ──

/**
 * Map over `items` concurrently, calling `fn(item, index)` for each.
 * Failed items are collected rather than crashing the batch.
 *
 * @template T, R
 * @param {T[]} items
 * @param {(item: T, index: number) => Promise<R>} fn
 * @param {{ label?: string }} [opts]
 * @returns {Promise<{ results: R[], errors: { index: number, item: T, error: string }[] }>}
 */
export async function parallelMap(items, fn, opts = {}) {
  const label = opts.label || "parallelMap";
  const results = [];
  const errors = [];

  const tasks = items.map((item, idx) =>
    (async () => {
      try {
        const result = await fn(item, idx);
        results.push(result);
      } catch (err) {
        const message = err.response?.data?.message || err.message || String(err);
        log.warn(`${label} [${idx}] failed: ${message}`);
        errors.push({ index: idx, item, error: message });
      }
    })()
  );

  await Promise.all(tasks);

  log.info(
    `${label} — ${results.length} succeeded, ${errors.length} failed out of ${items.length}`
  );

  return { results, errors };
}

export default { throttledRequest, parallelMap, initLimiter, initConcurrency };
