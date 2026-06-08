// ═══════════════════════════════════════════════════════════════
// services/prospeo.js — Stages 2 & 3: Decision-Maker Scoping
//                        and Professional Email Resolution
// ═══════════════════════════════════════════════════════════════
//
// Stage 2  →  fetchDecisionMakers(domain)
//     Uses the new Prospeo /search-person endpoint to find C-suite/VP
//     personnel at a company domain.
//     Auth: X-KEY header
//     Body: { not_enriched_only, limit, filters: { person_search: { company_domain } } }
//
// Stage 3  →  resolveEmailFromLinkedIn(linkedinUrl)
//     Uses the new Prospeo /enrich-person endpoint to resolve a
//     LinkedIn profile into a verified work email address.
//     Auth: X-KEY header
//     Body: { data: { linkedin_url } }
//
// Prospeo NEW API reference (post-migration):
//   Base:         https://api.prospeo.io
//   Auth header:  X-KEY: <PROSPEO_API_KEY>
//   Docs:         https://prospeo.io/api-docs
// ═══════════════════════════════════════════════════════════════

import { throttledRequest } from "../utils/limiter.js";
import log from "../utils/logger.js";

const PROSPEO_BASE = "https://api.prospeo.io";

// ── Title keywords qualifying as C-suite / VP-level ──────────
const SENIORITY_KEYWORDS = [
  "ceo", "cto", "cfo", "coo", "cmo", "cio", "cso", "cro", "cpo",
  "chief", "co-founder", "cofounder", "founder",
  "president", "managing director",
  "vp", "vice president", "vice-president",
  "svp", "evp", "avp",
  "head of", "director",
  "partner", "general manager",
];

function isSeniorTitle(title) {
  if (!title || typeof title !== "string") return false;
  const lower = title.toLowerCase();
  return SENIORITY_KEYWORDS.some((kw) => lower.includes(kw));
}

// ─────────────────────────────────────────────────────────────
// STAGE 2: Decision-Maker Scoping  →  /search-person
// ─────────────────────────────────────────────────────────────

/**
 * Fetch C-suite and VP-level decision-makers for a single company domain.
 *
 * Uses the Prospeo /search-person endpoint with the nested
 * filters.person_search.company_domain filter structure.
 *
 * @param {string} domain   – e.g. "razorpay.com"
 * @param {string} apiKey   – Prospeo API key
 * @returns {Promise<Array<{name,firstName,lastName,title,company,domain,linkedinUrl}>>}
 */
export async function fetchDecisionMakers(domain, apiKey) {
  log.debug(`Prospeo — search-person for domain: ${domain}`);

  const res = await throttledRequest(
    {
      method: "POST",
      url: `${PROSPEO_BASE}/search-person`,
      headers: {
        "X-KEY": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      data: {
        page: 1,
        filters: {
          company: {
            websites: {
              include: [domain],
            },
          },
          person_seniority: {
            include: ['Founder/Owner', 'C-Suite', 'Vice President', 'Head', 'Director']
          }
        },
      },
    },
    `prospeo/search-person [${domain}]`
  );

  const body = res.data;

  // Prospeo returns { error, response: [...] } or { error, data: [...] }
  const people =
    body?.response ??
    body?.data ??
    body?.results ??
    body?.people ??
    [];

  if (!Array.isArray(people)) {
    log.warn(`Prospeo search-person for ${domain}: unexpected response shape`);
    return [];
  }

  const makers = [];
  const seen = new Set();

  for (const item of people) {
    const p = item.person || item; // Fallback in case of old flat structure
    const c = item.company || {};

    const title = p.current_job_title || p.title || p.job_title || "";
    
    // We don't strictly need isSeniorTitle because we natively filter via Prospeo person_seniority
    // but we can leave it as a safeguard if we want. For now, since the API does it, we proceed.

    const linkedin = p.linkedin_url || p.linkedin || p.profileUrl || "";

    // De-duplicate by LinkedIn URL within this domain
    const dedupeKey = linkedin || `${p.first_name}|${p.last_name}|${domain}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const firstName = p.first_name || p.firstName || "";
    const lastName = p.last_name || p.lastName || "";
    const fullName = p.full_name || p.name || `${firstName} ${lastName}`.trim();

    const companyName = c.name || p.company_name || domain;

    makers.push({
      name: fullName,
      firstName,
      lastName,
      title,
      company: companyName,
      domain,
      linkedinUrl: linkedin,
    });
  }

  log.debug(
    `Prospeo — ${domain}: ${people.length} contacts total, ` +
      `${makers.length} C-suite/VP after filtering`
  );

  return makers;
}

// ─────────────────────────────────────────────────────────────
// STAGE 3: Email Resolution via LinkedIn  →  /enrich-person
// ─────────────────────────────────────────────────────────────

/**
 * Resolve a LinkedIn profile URL into a verified work email address
 * using the Prospeo /enrich-person endpoint.
 *
 * IMPORTANT: The linkedin_url must be nested inside a `data` object.
 *
 * @param {string} linkedinUrl  – full LinkedIn profile URL
 * @param {string} apiKey       – Prospeo API key
 * @returns {Promise<{ email: string|null, verified: boolean, status: string }>}
 */
export async function resolveEmailFromLinkedIn(linkedinUrl, apiKey) {
  log.debug(`Prospeo — enrich-person for: ${linkedinUrl}`);

  const res = await throttledRequest(
    {
      method: "POST",
      url: `${PROSPEO_BASE}/enrich-person`,
      headers: {
        "X-KEY": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      // REQUIRED: linkedin_url must be wrapped in a 'data' object
      data: {
        data: {
          linkedin_url: linkedinUrl,
        },
      },
    },
    `prospeo/enrich-person [${linkedinUrl.slice(-30)}]`
  );

  const body = res.data;

  // Response shape: { error, person: { email, email_status, ... } }
  const person = body?.person ?? body?.response ?? body?.data ?? {};

  const emailRaw =
    person?.email ||
    person?.work_email ||
    person?.professional_email ||
    body?.email ||
    null;

  let emailValue = null;
  let emailStatus =
    person?.email_status ||
    person?.email_verification ||
    body?.email_status ||
    "unknown";

  if (emailRaw && typeof emailRaw === 'object') {
    emailValue = emailRaw.email;
    emailStatus = emailRaw.status || emailStatus;
  } else if (typeof emailRaw === 'string') {
    emailValue = emailRaw;
  }

  const verified = isDeliverable(emailStatus);

  return {
    email: emailValue || null,
    verified,
    status: emailStatus,
  };
}

/**
 * Conservative deliverability check.
 * Only accept positively verified statuses — exclude risky/catch-all/unknown.
 */
function isDeliverable(status) {
  if (!status || typeof status !== "string") return false;
  const s = status.toLowerCase();
  return s === "valid" || s === "verified" || s === "deliverable";
}

export default { fetchDecisionMakers, resolveEmailFromLinkedIn };
