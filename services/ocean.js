// ═══════════════════════════════════════════════════════════════
// services/ocean.js — Stage 1: Ocean.io Lookalike Company Sourcing
// ═══════════════════════════════════════════════════════════════
//
// Takes a seed company domain and expands it into a de-duplicated
// list of lookalike target domains via the Ocean.io API.
//
// Ocean.io API v3 (confirmed working schema):
//   POST https://api.ocean.io/v3/search/companies
//   Auth: X-Api-Token header
//   Body: { size, searchAfter?, companiesFilters: { lookalikeDomains: [domain] } }
//   Response: { total, creditsUsed, searchAfter, companies: [{ company, relevance }] }
//   Pagination: cursor-based via searchAfter token (NOT page/from/offset)
// ═══════════════════════════════════════════════════════════════

import { throttledRequest } from "../utils/limiter.js";
import log from "../utils/logger.js";

const OCEAN_BASE = "https://api.ocean.io/v3";

/**
 * Fetch all lookalike company domains for the given seed domain.
 *
 * Uses Ocean.io's cursor-based pagination (searchAfter token).
 * Stops when: no more results, searchAfter is absent, or MAX_PAGES reached.
 *
 * @param {string} seedDomain  – e.g. "stripe.com"
 * @param {string} apiKey      – Ocean.io API key (X-Api-Token)
 * @param {number} maxPages    – Maximum pages to fetch
 * @param {number} size        – Items per page
 * @returns {Promise<string[]>} – De-duplicated array of domain strings
 */
export async function fetchLookalikes(seedDomain, apiKey, maxPages = 1, size = 15) {
  log.info(`Ocean.io — sourcing lookalikes for seed domain: ${seedDomain}`);
  log.info(`Ocean.io — will fetch up to ${maxPages} pages × ${size} = ${maxPages * size} domains max.`);

  const allDomains = new Set();
  let searchAfter = null;   // cursor token for next page; null = first page
  let pageNum = 0;

  while (pageNum < maxPages) {
    pageNum++;
    log.debug(`Ocean.io — requesting page ${pageNum} (cursor: ${searchAfter ?? "start"})`);

    // Build request body — only include searchAfter when we have a cursor
    const requestBody = {
      size,
      companiesFilters: {
        lookalikeDomains: [seedDomain],
      },
    };

    if (searchAfter) {
      requestBody.searchAfter = searchAfter;
    }

    let res;
    try {
      res = await throttledRequest(
        {
          method: "POST",
          url: `${OCEAN_BASE}/search/companies`,
          headers: {
            "X-Api-Token": apiKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          data: requestBody,
        },
        `ocean.io/search p${pageNum}`
      );
    } catch (err) {
      const status = err.response?.status;
      if (status === 402) {
        // 402 = credit limit reached — stop pagination, keep what we have
        log.warn(
          `Ocean.io — credit limit reached on page ${pageNum} (HTTP 402). ` +
            `Using the ${allDomains.size} domains collected so far.`
        );
        break;
      }
      // Any other error: log and stop pagination rather than crashing the pipeline
      log.warn(
        `Ocean.io — page ${pageNum} failed (${status ?? err.code}): ${err.message}. ` +
          `Stopping pagination with ${allDomains.size} domains collected.`
      );
      break;
    }

    const body = res.data;
    const companies = body?.companies ?? [];

    if (!Array.isArray(companies) || companies.length === 0) {
      log.debug("Ocean.io — empty page; stopping pagination.");
      break;
    }

    // Each item is { company: { domain, name, ... }, relevance: ... }
    for (const item of companies) {
      const domain = extractDomain(item?.company ?? item);
      if (domain && domain !== seedDomain) {
        allDomains.add(domain);
      }
    }

    log.info(
      `Ocean.io — page ${pageNum}: ${companies.length} companies ` +
        `(${allDomains.size} unique lookalike domains total)`
    );

    // Advance the cursor — if no searchAfter returned, we've hit the last page
    const nextCursor = body?.searchAfter ?? null;
    if (!nextCursor || companies.length < size) {
      log.debug("Ocean.io — no more pages (cursor exhausted or partial page).");
      break;
    }

    searchAfter = nextCursor;
  }

  if (pageNum >= maxPages) {
    log.warn(`Ocean.io — reached maxPages (${maxPages}) safety cap.`);
  }

  const domains = [...allDomains];
  log.success(`Ocean.io — found ${domains.length} unique lookalike domains.`);
  return domains;
}

// ── Helpers ──────────────────────────────────────────────────

/**
 * Safely extract and normalise the domain string from a company object.
 * Handles both nested { company: {...} } and flat object shapes.
 */
function extractDomain(companyObj) {
  const raw =
    companyObj?.domain ||
    companyObj?.primaryDomain ||
    companyObj?.rootUrl ||
    companyObj?.website ||
    companyObj?.url ||
    null;

  if (!raw || typeof raw !== "string") return null;

  // Strip protocol, www prefix, path, and trailing slashes
  return raw
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split("/")[0]      // drop any path component
    .toLowerCase()
    .trim();
}

export default { fetchLookalikes };
