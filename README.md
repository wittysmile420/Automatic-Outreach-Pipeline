# 🚀 Outreach Pipeline Engine

> **One domain in → lookalikes, decision-makers, verified emails, automated outreach.**
>
> A production-grade, zero-humans-in-the-loop CLI that automates the complete cold-outreach pipeline from a single seed company domain.

---

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Account Setup Guide](#account-setup-guide)
- [Installation](#installation)
- [Configuration](#configuration)
- [Execution Manual](#execution-manual)
- [Pipeline Stages](#pipeline-stages)
- [Resilience Features](#resilience-features)
- [Logs & Diagnostics](#logs--diagnostics)
- [File Structure](#file-structure)

---

## Architecture Overview

```
[CLI Input: domain]
    │
    ▼
┌──────────────────────────────────┐
│  Stage 1: Ocean.io               │  Expand seed domain into
│  Lookalike Company Sourcing      │  lookalike target companies
└──────────┬───────────────────────┘
           │  array of domains
           ▼
┌──────────────────────────────────┐
│  Stage 2: Prospeo (Part A)       │  Identify C-suite / VP
│  Decision-Maker Scoping          │  decision-makers per domain
└──────────┬───────────────────────┘
           │  contacts with LinkedIn URLs
           ▼
┌──────────────────────────────────┐
│  Stage 3: Prospeo (Part B)       │  Resolve LinkedIn profiles
│  Email Resolution                │  into verified work emails
└──────────┬───────────────────────┘
           │  verified email addresses
           ▼
┌──────────────────────────────────┐
│  ⛨ Safety Checkpoint             │  Interactive Y/N gate —
│  Summary Table + Confirmation    │  abort saves state
└──────────┬───────────────────────┘
           │  user confirms "Y"
           ▼
┌──────────────────────────────────┐
│  Stage 4: Brevo                  │  Send personalised
│  Automated Email Dispatch        │  outreach emails
└──────────────────────────────────┘
```

---

## Account Setup Guide

Before running the pipeline, you must configure accounts on three external platforms and obtain API keys.

### 1. Procure a Custom Domain

You need a professional email address on a custom domain (not `@gmail.com`).

- **Register a domain** via [Namecheap](https://www.namecheap.com/), [Cloudflare Registrar](https://www.cloudflare.com/products/registrar/), or the [GitHub Student Developer Pack](https://education.github.com/pack) (free `.me` domain via Namecheap).
- **Set up email hosting** with a provider like [Zoho Mail](https://www.zoho.com/mail/) (free tier), [Google Workspace](https://workspace.google.com/), or [ProtonMail](https://proton.me/business).
- Configure DNS records (MX, SPF, DKIM, DMARC) for your domain to ensure deliverability.

### 2. Ocean.io Account & API Key

1. Go to [Ocean.io](https://ocean.io/) and create an account using your **custom domain email**.
2. Navigate to **Settings → API** in the Ocean.io dashboard.
3. Generate an API key and copy it.

### 3. Prospeo Account & API Key

1. Sign up at [Prospeo.io](https://prospeo.io/).
2. Go to **Dashboard → API Settings**.
3. Copy your API key. Prospeo is used for **both** Stage 2 (domain search) and Stage 3 (LinkedIn email finder) — a single key covers both endpoints.

### 4. Brevo Account & API Key

1. Create an account at [Brevo](https://www.brevo.com/) (formerly Sendinblue).
2. **Verify your custom domain** under **Settings → Senders & IP → Domains**.
3. Add and verify a **sender email address** under **Settings → Senders & IP → Senders**.
4. Generate an API key under **Settings → SMTP & API → API Keys**.

---

## Installation

```bash
# Clone the repository
git clone <repo-url>
cd Round_0

# Install dependencies
npm install
```

### Prerequisites

- **Node.js** ≥ 18 (ESM support required)
- **npm** ≥ 9

---

## Configuration

1. Copy the environment template:

   ```bash
   cp .env.example .env
   ```

2. Edit `.env` and fill in your real API keys and sender identity:

   ```ini
   OCEAN_IO_API_KEY=sk_live_xxxxxxxxxxxxxxxxxxxx
   PROSPEO_API_KEY=xxxxxxxxxxxxxxxxxxxx
   BREVO_API_KEY=xkeysib-xxxxxxxxxxxxxxxxxxxx

   SENDER_EMAIL=you@yourdomain.com
   SENDER_NAME=Your Name

   # Tuning (optional — these have sensible defaults)
   GLOBAL_TIMEOUT_MS=10000
   MAX_RETRY_ATTEMPTS=3
   RATE_LIMIT_RPS=5
   CONCURRENCY_LIMIT=10
   ```

3. The engine validates all env vars on startup with Zod. If anything is missing, you'll get a clear error message listing exactly what needs fixing.

---

## Execution Manual

### Run the Full Pipeline

```bash
node index.js run stripe.com
```

This fires all 4 stages sequentially. Between Stage 3 and Stage 4, the engine pauses with an interactive safety checkpoint.

### Resume After a Crash

If the process crashes mid-run (network failure, Ctrl+C, etc.), the engine saves progress to `pipeline_state.json`. Resume from where it left off:

```bash
node index.js run stripe.com --resume
```

### Dry Run (No Emails)

Run Stages 1–3 (sourcing, scoping, email resolution) without actually sending any emails:

```bash
node index.js run stripe.com --dry-run
```

### Check Pipeline Status

View the current state of a running or paused pipeline:

```bash
node index.js status
```

### Clear Saved State

Wipe the saved pipeline state to start fresh:

```bash
node index.js clear
```

### Interacting with the Safety Checkpoint

After Stage 3 completes, the engine prints a summary table:

```
┌────────────────────────────────────────┬──────────┬──────────────────┐
│ Metric                                 │ Count    │ Status           │
├────────────────────────────────────────┼──────────┼──────────────────┤
│ Lookalike companies (Stage 1)          │ 47       │ ✔                │
│ C-suite/VP profiles (Stage 2)         │ 112      │ ✔                │
│ Verified email addresses (Stage 3)     │ 83       │ ✔                │
│ Outreach emails sent (Stage 4)         │ 0        │ —                │
└────────────────────────────────────────┴──────────┴──────────────────┘

? Do you want to proceed with sending outreach emails? (y/N)
```

- **Y** → Stage 4 fires and sends personalised emails via Brevo.
- **N** → Pipeline aborts gracefully, state is saved, and you can resume later.

---

## Pipeline Stages

| Stage | Service    | Input                | Output                           |
| ----- | ---------- | -------------------- | -------------------------------- |
| 1     | Ocean.io   | Seed domain string   | De-duplicated lookalike domains  |
| 2     | Prospeo    | Domain array         | C-suite/VP contacts + LinkedIn   |
| 3     | Prospeo    | LinkedIn URLs        | Verified corporate email addresses|
| ⛨     | —          | Summary table        | User Y/N confirmation            |
| 4     | Brevo      | Enriched contacts    | Sent outreach emails             |

---

## Resilience Features

| Feature                     | Description                                                                              |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| **Token-Bucket Rate Limiter** | Enforces configurable requests-per-second ceiling across all API calls.                 |
| **Exponential Backoff**       | Retries on 429/5xx with randomised jitter (1s → 2s → 4s → … capped at 30s).            |
| **Concurrency Semaphore**     | Caps parallel in-flight requests to prevent connection pool exhaustion.                  |
| **Fault Isolation**           | Per-item failures (bad domain, missing LinkedIn, etc.) are logged and skipped — never crash the batch. |
| **State Persistence**         | `pipeline_state.json` checkpoints after each stage. Resume with `--resume` after crashes.|
| **Zod Schema Validation**     | Environment variables are validated at startup — fail fast with clear error messages.    |
| **De-duplication**            | Domains and contacts are de-duplicated at every stage boundary.                          |
| **Email Quality Gating**      | Only "valid"/"verified"/"deliverable" emails pass Stage 3; risky/catch-all are excluded. |

---

## Logs & Diagnostics

All logs are written to the `logs/` directory:

| File              | Contents                                          |
| ----------------- | ------------------------------------------------- |
| `activity.log`    | Timestamped operational progress (all stages)      |
| `error.log`       | Warnings, failed API calls, and error stack traces |

Stdout output uses coloured formatting via `picocolors` for real-time monitoring.

Set `DEBUG=1` for verbose trace-level output:

```bash
DEBUG=1 node index.js run stripe.com
```

---

## File Structure

```
Round_0/
├── index.js                 # CLI entry point & pipeline orchestrator
├── config.js                # Zod-validated environment configuration
├── package.json             # Project manifest (ESM, dependencies)
├── .env.example             # Environment variable template
├── .gitignore               # Excludes .env, logs/, node_modules/
│
├── services/
│   ├── ocean.js             # Stage 1: Ocean.io lookalike sourcing
│   ├── prospeo.js           # Stage 2 & 3: Prospeo decision-makers + email
│   └── brevo.js             # Stage 4: Brevo transactional email dispatch
│
├── utils/
│   ├── limiter.js           # Token-bucket rate limiter + backoff + semaphore
│   ├── logger.js            # Dual-output logger (stdout + file)
│   └── state.js             # JSON state persistence & crash recovery
│
├── logs/                    # Auto-created at runtime
│   ├── activity.log
│   └── error.log
│
├── pipeline_state.json      # Auto-created at runtime (crash recovery)
├── README.md
└── INTERVIEW.md
```

---

## License

MIT
