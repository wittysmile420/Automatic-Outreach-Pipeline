# 📡 API Documentation & Backend Architecture Reference

> **Outreach Pipeline Engine** — Complete API contract specification for all external integrations.
> This document covers backend architecture decisions, every API endpoint used, full request/response schemas, auth patterns, rate limits, and error handling strategy.

---

## Table of Contents

1. [Backend Architecture Overview](#1-backend-architecture-overview)
2. [Service Communication Model](#2-service-communication-model)
3. [Ocean.io API — Stage 1](#3-oceanio-api--stage-1)
4. [Prospeo API — Stage 2 (Domain Search)](#4-prospeo-api--stage-2-domain-search)
5. [Prospeo API — Stage 3 (LinkedIn Email Finder)](#5-prospeo-api--stage-3-linkedin-email-finder)
6. [Brevo Transactional Email API — Stage 4](#6-brevo-transactional-email-api--stage-4)
7. [Cross-Cutting: Rate Limiting & Retry Model](#7-cross-cutting-rate-limiting--retry-model)
8. [Error Code Reference](#8-error-code-reference)
9. [Data Contract Schemas (Stage I/O)](#9-data-contract-schemas-stage-io)
10. [Environment Variable Reference](#10-environment-variable-reference)

---

## 1. Backend Architecture Overview

```
┌────────────────────────────────────────────────────────────────────┐
│                    CLI LAYER  (index.js)                           │
│   Commander.js parses args → orchestrates stage sequencing         │
│   Enquirer.js drives interactive Y/N safety checkpoint             │
└───────────────────────────┬────────────────────────────────────────┘
                            │
          ┌─────────────────┼──────────────────────┐
          │                 │                      │
          ▼                 ▼                      ▼
┌─────────────────┐ ┌─────────────────┐ ┌──────────────────────┐
│  services/      │ │  services/      │ │  services/           │
│  ocean.js       │ │  prospeo.js     │ │  brevo.js            │
│                 │ │                 │ │                      │
│  fetchLookalikes│ │  fetchDecision  │ │  sendOutreachEmail() │
│  ()             │ │  Makers()       │ │  sendBatch()         │
│                 │ │                 │ │                      │
│                 │ │  resolveEmail   │ │                      │
│                 │ │  FromLinkedIn() │ │                      │
└────────┬────────┘ └────────┬────────┘ └──────────┬───────────┘
         │                   │                     │
         └───────────────────┴─────────────────────┘
                             │
              ┌──────────────▼──────────────┐
              │     UTILITY LAYER            │
              │                              │
              │  utils/limiter.js            │
              │  ├─ TokenBucket (rate gate)  │
              │  ├─ Semaphore (concurrency)  │
              │  └─ throttledRequest()       │
              │                              │
              │  utils/logger.js             │
              │  ├─ stdout (picocolors)      │
              │  └─ logs/error.log (file)    │
              │                              │
              │  utils/state.js              │
              │  └─ pipeline_state.json      │
              └──────────────────────────────┘
```

### Key Architectural Principles

| Principle | Implementation |
|---|---|
| **Strict Module Isolation** | Each stage is a standalone service file; stages communicate only via function arguments |
| **Single Responsibility** | `ocean.js` — source only; `prospeo.js` — scope + resolve only; `brevo.js` — send only |
| **Shared Infrastructure** | Rate limiting, logging, state persistence are global singletons, injected once at startup |
| **Clean I/O Contracts** | Stage N output type === Stage N+1 input type; zero implicit dependencies |
| **Fail-Fast Config** | Zod validates all env vars before any network I/O is attempted |

---

## 2. Service Communication Model

All external HTTP calls are routed through a single execution wrapper:

```
Service Function Call
        │
        ▼
throttledRequest(axiosCfg, label)        ← utils/limiter.js
        │
        ├─ await bucket.acquire()        ← Token-bucket rate gate (RPS ceiling)
        ├─ await semaphore.acquire()     ← Concurrency gate (max parallel in-flight)
        ├─ axios({ ...axiosCfg, timeout }) ← Actual HTTP call
        │
        ├─ on 429/5xx/ECONNRESET → retry with exponential backoff + jitter
        └─ on success → return AxiosResponse
```

This means **every single external call** — regardless of which provider — benefits from:
- Automatic rate throttling
- Automatic concurrency capping
- Automatic retry with backoff
- Automatic timeout enforcement

---

## 3. Ocean.io API — Stage 1

**Purpose:** Given a seed company domain, return a list of firmographically similar ("lookalike") company domains.

**Provider:** [Ocean.io](https://ocean.io/)  
**Official Docs:** [docs.ocean.io](https://docs.ocean.io/)  
**Used In:** `services/ocean.js` → `fetchLookalikes(seedDomain, apiKey)`

---

### 3.1 Authentication

| Field | Value |
|---|---|
| Type | Bearer Token |
| Header | `Authorization: Bearer <OCEAN_IO_API_KEY>` |
| Where to obtain | Ocean.io Dashboard → Settings → API |

---

### 3.2 Endpoint: Find Similar Companies

```
POST https://api.ocean.io/v1/companies/similar
```

#### Request Headers

```http
Authorization: Bearer <OCEAN_IO_API_KEY>
Content-Type: application/json
Accept: application/json
```

#### Request Body (JSON)

```jsonc
{
  "domain": "stripe.com",      // REQUIRED — seed company domain
  "page": 1,                   // OPTIONAL — 1-indexed page number (default: 1)
  "per_page": 50,              // OPTIONAL — results per page (max: 50)
  "filters": {}                // OPTIONAL — firmographic filter object
}
```

#### Supported Filters Object (all optional)

```jsonc
{
  "employee_count": {
    "min": 10,
    "max": 500
  },
  "revenue": {
    "min": 1000000,
    "max": 50000000
  },
  "countries": ["US", "GB", "IN"],
  "industries": ["fintech", "saas"],
  "technologies": ["AWS", "Stripe"]
}
```

#### Response Body (JSON)

```jsonc
{
  "total": 248,                // Total matching companies across all pages
  "page": 1,
  "per_page": 50,
  "results": [
    {
      "domain": "adyen.com",
      "name": "Adyen",
      "description": "Global payments platform",
      "employee_count": 3500,
      "country": "NL",
      "industry": "fintech",
      "website": "https://adyen.com",
      "linkedin_url": "https://linkedin.com/company/adyen"
    }
    // ... up to per_page items
  ]
}
```

#### Pagination Strategy (implemented in `ocean.js`)

```
Page 1 → Page 2 → ... → until:
  a) results.length < per_page (last partial page)
  b) page * per_page >= total (all pages consumed)
  c) results is empty
```

#### Rate Limits

| Limit Type | Value |
|---|---|
| Requests per second | Varies by plan (default: 5 RPS safe) |
| Monthly call quota | Plan-dependent |
| Retry-after on 429 | Respect `Retry-After` header or use backoff |

---

## 4. Prospeo API — Stage 2 (Domain Search)

**Purpose:** Given a company domain, return a list of people who work there — filtered to C-suite/VP seniority levels.

**Provider:** [Prospeo.io](https://prospeo.io/)  
**Official Docs:** [prospeo.io/api](https://prospeo.io/api)  
**Used In:** `services/prospeo.js` → `fetchDecisionMakers(domain, apiKey)`

---

### 4.1 Authentication

| Field | Value |
|---|---|
| Type | API Key in request body |
| Field name | `key` (inside JSON body) |
| Where to obtain | Prospeo Dashboard → API Settings |

> **Note:** Prospeo passes the API key as a body parameter, not a header. Our `throttledRequest` wrapper handles this transparently.

---

### 4.2 Endpoint: Domain Search

```
POST https://api.prospeo.io/domain-search
```

#### Request Headers

```http
Content-Type: application/json
Accept: application/json
```

#### Request Body (JSON)

```jsonc
{
  "key": "<PROSPEO_API_KEY>",  // REQUIRED — API key
  "domain": "acme.com",        // REQUIRED — company domain to search
  "limit": 100                 // OPTIONAL — max results (up to 100)
}
```

#### Response Body (JSON)

```jsonc
{
  "error": false,
  "credits_left": 487,
  "response": [
    {
      "first_name": "Jane",
      "last_name": "Smith",
      "full_name": "Jane Smith",
      "title": "Chief Executive Officer",
      "linkedin": "https://linkedin.com/in/jane-smith-ceo",
      "company_name": "Acme Corp",
      "email": "jane@acme.com",           // may be null
      "email_status": "valid"             // or "unknown", "risky", etc.
    }
    // ... more contacts
  ]
}
```

#### Seniority Filter (applied in code, not in API)

The API returns all contacts for the domain. Our code applies a post-filter using these title keywords:

```javascript
const SENIORITY_KEYWORDS = [
  "ceo", "cto", "cfo", "coo", "cmo", "cio", "cso", "cro", "cpo",
  "chief", "co-founder", "cofounder", "founder",
  "president", "managing director",
  "vp", "vice president", "vice-president",
  "svp", "evp", "avp",
  "head of", "director",
  "partner", "general manager"
];
```

#### Output Contract (per contact)

```typescript
{
  name:        string,   // full name
  firstName:   string,
  lastName:    string,
  title:       string,   // job title
  company:     string,   // company name
  domain:      string,   // company domain (added by our code)
  linkedinUrl: string    // LinkedIn profile URL
}
```

#### Credit Consumption

- Each domain search request consumes **1 credit**
- State persistence prevents re-querying the same domain on resume

#### Rate Limits

| Limit Type | Value |
|---|---|
| Requests per second | ~3–5 RPS (free tier); higher on paid |
| Monthly credits | Plan-dependent |
| HTTP 429 handling | Exponential backoff: 1s → 2s → 4s → max 30s |

---

## 5. Prospeo API — Stage 3 (LinkedIn Email Finder)

**Purpose:** Given a LinkedIn profile URL, resolve it into a verified professional work email address.

**Provider:** [Prospeo.io](https://prospeo.io/)  
**Official Docs:** [prospeo.io/api](https://prospeo.io/api)  
**Used In:** `services/prospeo.js` → `resolveEmailFromLinkedIn(linkedinUrl, apiKey)`

---

### 5.1 Authentication

Same as Stage 2 — API key passed as a body parameter:

```jsonc
{ "key": "<PROSPEO_API_KEY>" }
```

---

### 5.2 Endpoint: LinkedIn Email Finder

```
POST https://api.prospeo.io/linkedin-email-finder
```

#### Request Headers

```http
Content-Type: application/json
Accept: application/json
```

#### Request Body (JSON)

```jsonc
{
  "key": "<PROSPEO_API_KEY>",
  "url": "https://www.linkedin.com/in/jane-smith-ceo"  // REQUIRED — full LinkedIn URL
}
```

> **Requirement:** The `url` must be a full LinkedIn profile URL (not a username alone).

#### Response Body (JSON)

```jsonc
{
  "error": false,
  "credits_left": 486,
  "response": {
    "email": "jane.smith@acme.com",
    "email_status": "valid",         // key deliverability field
    "first_name": "Jane",
    "last_name": "Smith",
    "full_name": "Jane Smith",
    "linkedin_url": "https://linkedin.com/in/jane-smith-ceo",
    "company": "Acme Corp"
  }
}
```

#### Email Status Values & Pipeline Treatment

| Status | Meaning | Pipeline Action |
|---|---|---|
| `valid` | SMTP-verified deliverable address | ✅ **Include** in Stage 4 |
| `verified` | Independently confirmed deliverable | ✅ **Include** in Stage 4 |
| `deliverable` | Alias for valid/verified | ✅ **Include** in Stage 4 |
| `risky` | Might bounce or be role-based | ❌ **Exclude** — logged to `error.log` |
| `catch-all` | Domain accepts all mail (unverifiable) | ❌ **Exclude** — logged to `error.log` |
| `invalid` | SMTP confirmed undeliverable | ❌ **Exclude** — logged to `error.log` |
| `unknown` | Status could not be determined | ❌ **Exclude** — logged to `error.log` |

> **Why exclude catch-all?**  
> Catch-all domains accept any email address (valid or not), making it impossible to verify deliverability. Sending to catch-all addresses degrades sender reputation and risks spam classification.

#### Credit Consumption

- Each LinkedIn email resolution request consumes **1 credit**
- Contacts without LinkedIn URLs are skipped (no credit wasted)
- Resume cursors prevent re-resolving already-processed URLs

---

## 6. Brevo Transactional Email API — Stage 4

**Purpose:** Send personalised outreach emails to each verified contact in the enriched list.

**Provider:** [Brevo](https://www.brevo.com/) (formerly Sendinblue)  
**Official Docs:** [developers.brevo.com](https://developers.brevo.com/)  
**Used In:** `services/brevo.js` → `sendOutreachEmail()` / `sendBatch()`

---

### 6.1 Authentication

| Field | Value |
|---|---|
| Type | API Key in HTTP header |
| Header | `api-key: <BREVO_API_KEY>` |
| Where to obtain | Brevo Dashboard → Settings → SMTP & API → API Keys |

> **Critical:** The sender email address must be verified under Brevo Settings → Senders & IP → Senders, and your sending domain should have SPF/DKIM/DMARC DNS records configured.

---

### 6.2 Endpoint: Send Transactional Email

```
POST https://api.brevo.com/v3/smtp/email
```

#### Request Headers

```http
api-key: <BREVO_API_KEY>
Content-Type: application/json
Accept: application/json
```

#### Request Body (JSON)

```jsonc
{
  "sender": {
    "name": "John Doe",                         // REQUIRED
    "email": "john@yourdomain.com"              // REQUIRED — must be Brevo-verified
  },
  "to": [
    {
      "email": "jane.smith@acme.com",           // REQUIRED — recipient email
      "name": "Jane Smith"                      // OPTIONAL — recipient display name
    }
  ],
  "subject": "Quick question, Jane",            // REQUIRED
  "htmlContent": "<p>Hi Jane, ...</p>",         // REQUIRED (or textContent)
  "textContent": "Hi Jane, ...",                // OPTIONAL — plain text fallback
  "tags": ["outreach-pipeline", "acme.com"],   // OPTIONAL — for Brevo analytics
  "headers": {                                  // OPTIONAL
    "X-Mailin-custom": "custom_value"
  }
}
```

#### Response Body (JSON) — Success (HTTP 201 Created)

```jsonc
{
  "messageId": "<202501071234.12345678@smtp-relay.brevo.com>"
}
```

#### Response Body — Error (HTTP 4xx)

```jsonc
{
  "code": "invalid_parameter",
  "message": "sender email is not verified"
}
```

#### Email Template Design (Copywriting Engine)

Three rotating templates are implemented in `brevo.js`, each using `{{variable}}` placeholders:

| Variable | Source |
|---|---|
| `{{firstName}}` | Contact's first name from Prospeo |
| `{{name}}` | Contact's full name |
| `{{title}}` | Contact's job title |
| `{{company}}` | Company name from Prospeo |
| `{{domain}}` | Company domain |
| `{{senderName}}` | From `SENDER_NAME` env var |
| `{{senderEmail}}` | From `SENDER_EMAIL` env var |

Template rotation is round-robin by batch index: `templates[index % templates.length]`

#### Rate Limits

| Limit Type | Value |
|---|---|
| Free tier | 300 emails/day |
| Starter plan | Based on plan |
| API rate limit | ~10 req/sec (transactional) |
| HTTP 429 handling | Exponential backoff applied |

#### Brevo Sending Prerequisites Checklist

- [ ] Custom domain registered (e.g. `yourdomain.com`)
- [ ] Sender email verified in Brevo dashboard
- [ ] SPF record added to DNS: `v=spf1 include:spf.brevo.com mx ~all`
- [ ] DKIM record added to DNS (from Brevo dashboard)
- [ ] DMARC record added to DNS: `v=DMARC1; p=none; rua=mailto:dmarc@yourdomain.com`

---

## 7. Cross-Cutting: Rate Limiting & Retry Model

All three APIs share the same resilience infrastructure from `utils/limiter.js`.

### Token Bucket Algorithm

```
Capacity:    RATE_LIMIT_RPS tokens (e.g. 5)
Refill rate: RATE_LIMIT_RPS tokens/second
Behaviour:   Allows short bursts, throttles to steady-state RPS
```

When a request arrives:
1. Refill bucket based on elapsed time since last refill
2. If `tokens >= 1` → consume 1 token, proceed immediately
3. If `tokens < 1` → sleep until next token is available, then proceed

### Semaphore Concurrency Control

```
Max concurrent in-flight requests: CONCURRENCY_LIMIT (default: 10)
```

Prevents connection pool exhaustion and avoids overwhelming API servers with simultaneous requests, even if the token bucket allows them.

### Exponential Backoff with Full Jitter

Triggered on: `HTTP 429`, `HTTP 502`, `HTTP 503`, `HTTP 504`, `ECONNRESET`, `ETIMEDOUT`, `ECONNABORTED`

```
attempt 0:  base=1000ms   + jitter(0–1000ms)
attempt 1:  base=2000ms   + jitter(0–1000ms)
attempt 2:  base=4000ms   + jitter(0–1000ms)
attempt 3:  base=8000ms   + jitter(0–1000ms)
...         (capped at 30000ms)
```

After `MAX_RETRY_ATTEMPTS` exhausted without success → error is thrown to the calling service.

### Fault Isolation via `parallelMap()`

```javascript
parallelMap(items, async (item) => {
  // Per-item try/catch — failures captured, not thrown
}, { label: "Stage N" })
// Returns: { results: [], errors: [] }
// Pipeline continues with successful results
```

This ensures that if 3 out of 50 domain lookups fail, the pipeline processes the other 47 cleanly.

---

## 8. Error Code Reference

### HTTP Status Codes & Handling

| Code | Meaning | Action |
|---|---|---|
| `200 OK` | Success | Process response |
| `201 Created` | Created (Brevo send) | Capture `messageId` |
| `400 Bad Request` | Malformed request | Log, skip item, **no retry** |
| `401 Unauthorized` | Invalid API key | **Fatal** — abort with clear message |
| `403 Forbidden` | Account restricted | **Fatal** — abort with clear message |
| `404 Not Found` | Resource not found | Log, skip item, **no retry** |
| `422 Unprocessable` | Validation error | Log, skip item, **no retry** |
| `429 Too Many Requests` | Rate limited | **Retry** with exponential backoff |
| `500 Internal Server Error` | Provider error | **Retry** with exponential backoff |
| `502 Bad Gateway` | Gateway error | **Retry** with exponential backoff |
| `503 Service Unavailable` | Provider down | **Retry** with exponential backoff |
| `504 Gateway Timeout` | Timeout at gateway | **Retry** with exponential backoff |

### Network-Level Error Codes

| Code | Meaning | Action |
|---|---|---|
| `ECONNRESET` | Connection reset by peer | **Retry** |
| `ETIMEDOUT` | Request timed out (≥ `GLOBAL_TIMEOUT_MS`) | **Retry** |
| `ECONNABORTED` | Axios timeout hit | **Retry** |
| `ENOTFOUND` | DNS resolution failure | **Fatal** — network is down |
| `ECONNREFUSED` | Connection refused | **Fatal** — wrong endpoint |

### Application-Level Error States

| Error | Source | Logged To |
|---|---|---|
| Domain lookup returned 0 contacts | Stage 2 Prospeo | `stageErrors.stage2` + `error.log` |
| LinkedIn URL missing for a contact | Stage 3 skip | `stageErrors.stage3` + `error.log` |
| Email resolved as risky/catch-all | Stage 3 filter | `stageErrors.stage3` + `error.log` |
| Brevo send rejected (invalid email) | Stage 4 | `stageErrors.stage4` + `error.log` |
| API key invalid (401) | Any stage | `error.log` + process abort |

---

## 9. Data Contract Schemas (Stage I/O)

### Stage 1 Output → Stage 2 Input

```typescript
// Array of plain domain strings
type Stage1Output = string[];
// Example:
["adyen.com", "mollie.com", "checkout.com", "klarna.com"]
```

### Stage 2 Output → Stage 3 Input

```typescript
type DecisionMaker = {
  name:        string;    // "Jane Smith"
  firstName:   string;    // "Jane"
  lastName:    string;    // "Smith"
  title:       string;    // "Chief Executive Officer"
  company:     string;    // "Adyen"
  domain:      string;    // "adyen.com"
  linkedinUrl: string;    // "https://linkedin.com/in/jane-smith"
};

type Stage2Output = DecisionMaker[];
```

### Stage 3 Output → Stage 4 Input

```typescript
type EnrichedContact = DecisionMaker & {
  email:    string;    // "jane.smith@adyen.com"
  verified: boolean;   // true (only verified contacts reach Stage 4)
  status:   string;    // "valid" | "verified" | "deliverable"
};

type Stage3Output = EnrichedContact[];
```

### Stage 4 Output (tracking)

```typescript
type SentRecord = EnrichedContact & {
  messageId: string;   // Brevo message ID
};

type FailedRecord = EnrichedContact & {
  error: string;       // error message
};
```

---

## 10. Environment Variable Reference

| Variable | Required | Default | Description |
|---|---|---|---|
| `OCEAN_IO_API_KEY` | ✅ Yes | — | Ocean.io Bearer token |
| `PROSPEO_API_KEY` | ✅ Yes | — | Prospeo API key (shared for Stages 2 & 3) |
| `BREVO_API_KEY` | ✅ Yes | — | Brevo transactional API key |
| `SENDER_EMAIL` | ✅ Yes | — | Verified sender email address (must be Brevo-verified) |
| `SENDER_NAME` | ✅ Yes | — | Sender display name |
| `GLOBAL_TIMEOUT_MS` | ❌ No | `10000` | Per-request HTTP timeout in milliseconds |
| `MAX_RETRY_ATTEMPTS` | ❌ No | `3` | Max retries per request before giving up |
| `RATE_LIMIT_RPS` | ❌ No | `5` | Max requests per second (token bucket capacity) |
| `CONCURRENCY_LIMIT` | ❌ No | `10` | Max parallel in-flight requests (semaphore) |
| `DEBUG` | ❌ No | — | Set to any truthy value to enable verbose trace logging |

> All env vars are validated at startup by Zod schema in `config.js`. Missing required vars produce a clear error listing exactly what needs fixing — the pipeline will not start with an incomplete configuration.

---

## External API Portals & Documentation Links

| Service | Dashboard | API Docs | Rate Limits |
|---|---|---|---|
| Ocean.io | [ocean.io/app](https://ocean.io/app) | [docs.ocean.io](https://docs.ocean.io/) | Settings → API Usage |
| Prospeo | [app.prospeo.io](https://app.prospeo.io) | [prospeo.io/api](https://prospeo.io/api) | Dashboard → Credits |
| Brevo | [app.brevo.com](https://app.brevo.com) | [developers.brevo.com](https://developers.brevo.com/) | Settings → Plan |

---

*Generated for: Outreach Pipeline Engine v1.0.0*
