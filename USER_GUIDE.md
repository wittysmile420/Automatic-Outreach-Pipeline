# 📘 User Guide — Outreach Pipeline Engine

> **Complete step-by-step guide** for setting up, configuring, running, testing, debugging, and extending the Outreach Pipeline Engine.

---

## Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [First-Time Setup](#2-first-time-setup)
3. [API Account Creation — Step by Step](#3-api-account-creation--step-by-step)
4. [Project Configuration](#4-project-configuration)
5. [Running the Pipeline](#5-running-the-pipeline)
6. [Understanding the Terminal Output](#6-understanding-the-terminal-output)
7. [The Safety Checkpoint — Detailed Walkthrough](#7-the-safety-checkpoint--detailed-walkthrough)
8. [Testing Everything](#8-testing-everything)
9. [Crash Recovery & Resume](#9-crash-recovery--resume)
10. [Reading Logs & Diagnostics](#10-reading-logs--diagnostics)
11. [Troubleshooting Common Errors](#11-troubleshooting-common-errors)
12. [Tuning Performance](#12-tuning-performance)
13. [Extending the Pipeline](#13-extending-the-pipeline)
14. [Project File Reference](#14-project-file-reference)

---

## 1. Prerequisites

Before you begin, ensure your environment meets these requirements:

### System Requirements

| Requirement | Minimum Version | How to Check |
|---|---|---|
| Node.js | ≥ 18.0.0 | `node --version` |
| npm | ≥ 9.0.0 | `npm --version` |
| OS | Windows / macOS / Linux | — |
| Internet | Active connection | — |

### Install Node.js (if needed)

Download from [nodejs.org](https://nodejs.org/) — choose the **LTS** release.  
Verify after install:

```bash
node --version   # should print v18.x.x or higher
npm --version    # should print 9.x.x or higher
```

---

## 2. First-Time Setup

### Step 1 — Clone / Download the Project

If you have the project as a folder:
```bash
# Navigate into the project directory
cd path/to/..
```

### Step 2 — Install Dependencies

```bash
npm install
```

Expected output:
```
added 40 packages, and audited 41 packages in 17s
found 0 vulnerabilities
```

> If you see `npm warn` messages — those are harmless. Only `npm ERR!` messages indicate a real problem.

### Step 3 — Create Your `.env` File

```bash
# On Windows (PowerShell):
Copy-Item .env.example .env

# On macOS/Linux:
cp .env.example .env
```

Now open `.env` in any text editor and fill in your API keys (see [Section 3](#3-api-account-creation--step-by-step) for how to get them).

### Step 4 — Verify the Setup

Run the following to check all modules load correctly:

```bash
node --input-type=module --eval "
import './config.js';
import './utils/logger.js';
import './utils/limiter.js';
import './utils/state.js';
import './services/ocean.js';
import './services/prospeo.js';
import './services/brevo.js';
console.log('✔ All modules OK');
"
```

Expected output: `✔ All modules OK`

If you see a config validation error, it means your `.env` is missing values — the error message will tell you exactly which ones.

---

## 3. API Account Creation — Step by Step

You need accounts on three services. Complete them in this order.

---

### 3A. Get a Custom Domain & Email (Required First)

Ocean.io requires a professional domain email to create an account (no `@gmail.com`).

**Option 1 — Free via GitHub Student Pack:**
1. Go to [education.github.com/pack](https://education.github.com/pack)
2. Claim a free `.me` domain from **Namecheap**
3. Set up free email hosting on [Zoho Mail](https://www.zoho.com/mail/) (free for 1 user)

**Option 2 — Paid (~$10/year):**
1. Register at [Namecheap](https://www.namecheap.com/) or [Cloudflare](https://www.cloudflare.com/products/registrar/)
2. Use [Zoho Mail](https://www.zoho.com/mail/) free tier for email hosting

**DNS Records to Configure (required for email deliverability):**

| Type | Name | Value |
|---|---|---|
| MX | `@` | Provided by your email host (e.g. Zoho) |
| TXT (SPF) | `@` | `v=spf1 include:zoho.com ~all` |
| TXT (DKIM) | `zoho._domainkey` | Provided by Zoho after verification |
| TXT (DMARC) | `_dmarc` | `v=DMARC1; p=none; rua=mailto:dmarc@yourdomain.com` |

> DNS changes can take up to 24 hours to propagate.

---

### 3B. Ocean.io Account & API Key

1. Go to [ocean.io](https://ocean.io/) → click **Get Started** / **Sign Up**
2. Sign up using your **custom domain email** (e.g. `you@yourdomain.com`)
3. Complete onboarding
4. Navigate to **Settings → API** in the dashboard
5. Click **Generate API Key**
6. Copy the key → paste into `.env` as `OCEAN_IO_API_KEY=sk_live_...`

> Ocean.io offers a free trial with limited credits. Their lookalike API requires a paid plan for full results.

---

### 3C. Prospeo Account & API Key

1. Go to [prospeo.io](https://prospeo.io/) → **Sign Up**
2. Verify your email
3. Go to **Dashboard → API** (left sidebar)
4. Your API key is shown on the API page — copy it
5. Paste into `.env` as `PROSPEO_API_KEY=...`

> Prospeo's free plan includes credits for domain search and LinkedIn email finder. **Both Stage 2 and Stage 3 use this single key.**

---

### 3D. Brevo Account, Domain Verification & API Key

**Step 1 — Create Account:**
1. Go to [brevo.com](https://www.brevo.com/) → **Sign Up Free**
2. Verify your email address

**Step 2 — Verify Your Sending Domain:**
1. Go to **Settings (gear icon)** → **Senders & IP** → **Domains**
2. Click **Add a Domain**
3. Enter your domain (e.g. `yourdomain.com`)
4. Brevo will show you DNS records to add — add them to your domain registrar
5. Click **Verify** once DNS has propagated (can take up to 24h)

**Step 3 — Add a Verified Sender:**
1. Go to **Settings → Senders & IP → Senders**
2. Click **Add a Sender**
3. Enter `you@yourdomain.com` and your name
4. Click the verification link in the email sent to that address

**Step 4 — Generate API Key:**
1. Go to **Settings → SMTP & API → API Keys**
2. Click **Generate a New API Key**
3. Name it (e.g. `outreach-pipeline`) → **Generate**
4. Copy the key immediately (it's shown only once)
5. Paste into `.env` as `BREVO_API_KEY=xkeysib-...`

---

## 4. Project Configuration

Open `.env` in your text editor. Here is a fully annotated example:

```ini
# ── Required API Keys ──────────────────────────────────────────
OCEAN_IO_API_KEY=sk_live_abc123def456...
PROSPEO_API_KEY=psp_xyz789...
BREVO_API_KEY=xkeysib-abc123...

# ── Your sender identity (must match Brevo-verified address) ───
SENDER_EMAIL=john@yourdomain.com
SENDER_NAME=John Doe

# ── Performance tuning (safe to leave as defaults) ─────────────

# How long to wait for a single HTTP request before timing out
GLOBAL_TIMEOUT_MS=10000

# How many times to retry a failed/rate-limited request
MAX_RETRY_ATTEMPTS=3

# Max API requests per second across all providers
RATE_LIMIT_RPS=5

# Max number of parallel in-flight requests
CONCURRENCY_LIMIT=10
```

### Configuration Validation

The engine validates `.env` on every startup. If anything is wrong, you'll see:

```
❌  Environment validation failed:
  • OCEAN_IO_API_KEY: OCEAN_IO_API_KEY is required
  • SENDER_EMAIL: SENDER_EMAIL must be a valid email

Copy .env.example → .env and fill in real values.
```

Fix the listed issues and re-run.

---

## 5. Running the Pipeline

### Basic Run

```bash
node index.js run stripe.com
```

Replace `stripe.com` with your actual seed domain. This runs all 4 stages end-to-end.

---

### All Available Commands

#### `run` — Execute the full pipeline

```bash
node index.js run <domain> [options]
```

| Option | Description |
|---|---|
| `<domain>` | Seed company domain (required). E.g. `stripe.com`, `notion.so` |
| `-r, --resume` | Resume from the last saved checkpoint |
| `--dry-run` | Run Stages 1–3 (no emails sent) — for testing/verification |
| `-h, --help` | Show help for this command |

**Examples:**
```bash
# Full pipeline run
node index.js run stripe.com

# Dry run — no emails will be sent
node index.js run stripe.com --dry-run

# Resume after a crash
node index.js run stripe.com --resume

# With verbose debug logging
DEBUG=1 node index.js run stripe.com
```

---

#### `status` — Check pipeline state

```bash
node index.js status
```

Shows a summary table of the current (or most recently saved) pipeline state:

```
┌────────────────────────────────────────┬──────────┬──────────┐
│ Metric                                 │ Count    │ Status   │
├────────────────────────────────────────┼──────────┼──────────┤
│ Lookalike companies (Stage 1)          │ 47       │ ✔        │
│ C-suite/VP profiles (Stage 2)         │ 112      │ ✔        │
│ Verified email addresses (Stage 3)     │ 83       │ ✔        │
│ Outreach emails sent (Stage 4)         │ 0        │ —        │
└────────────────────────────────────────┴──────────┴──────────┘
```

---

#### `clear` — Reset pipeline state

```bash
node index.js clear
```

Wipes `pipeline_state.json`. Use this before starting a fresh run on a new domain. Output:

```
✔ Pipeline state cleared.
```

---

#### `--help` — Show all commands

```bash
node index.js --help
node index.js run --help
```

---

## 6. Understanding the Terminal Output

The pipeline prints colour-coded, timestamped messages throughout execution.

### Output Legend

| Colour / Symbol | Meaning |
|---|---|
| 🟣 Magenta banner `═══` | Stage starting |
| 🔵 Cyan `ℹ` | Informational progress update |
| 🟢 Green `✔` | Success — stage or item completed |
| 🟡 Yellow `⚠` | Non-fatal warning — item skipped but pipeline continues |
| 🔴 Red `✖` | Error — written to `logs/error.log` |
| ⏱ Dim grey | Elapsed time at end |

### Example Full Run Output

```
   ╔═══════════════════════════════════════════════════════╗
   ║   🚀  OUTREACH PIPELINE ENGINE  v1.0.0               ║
   ║   Automated cold-outreach from a single domain       ║
   ╚═══════════════════════════════════════════════════════╝

[2026-01-07T08:30:00.000Z] ℹ  Starting fresh pipeline for seed domain: stripe.com

════════════════════════════════════════════════════════════
  STAGE 1: LOOKALIKE COMPANY SOURCING (Ocean.io)
════════════════════════════════════════════════════════════

[2026-01-07T08:30:00.500Z] ℹ  Ocean.io — sourcing lookalikes for seed domain: stripe.com
[2026-01-07T08:30:02.100Z] ℹ  Ocean.io — page 1: 50 companies (50 unique domains so far)
[2026-01-07T08:30:03.800Z] ℹ  Ocean.io — page 2: 47 companies (97 unique domains so far)
[2026-01-07T08:30:04.200Z] ✔  Ocean.io — found 97 unique lookalike domains.

════════════════════════════════════════════════════════════
  STAGE 2: DECISION-MAKER SCOPING (Prospeo)
════════════════════════════════════════════════════════════

[2026-01-07T08:30:05.000Z] ℹ  Stage 2 — decision makers — 94 succeeded, 3 failed out of 97
[2026-01-07T08:30:05.001Z] ✔  Stage 2 complete — 218 decision-makers identified.

════════════════════════════════════════════════════════════
  STAGE 3: PROFESSIONAL EMAIL RESOLUTION (Prospeo)
════════════════════════════════════════════════════════════

[2026-01-07T08:30:20.000Z] ⚠  14 contacts had unverifiable/risky emails — excluded.
[2026-01-07T08:30:20.001Z] ✔  Stage 3 complete — 147 verified email addresses.

════════════════════════════════════════════════════════════
  STAGE ⛨: SAFETY SUMMARY CHECKPOINT
════════════════════════════════════════════════════════════

┌────────────────────────────────────────┬──────────┬──────────┐
│ Metric                                 │ Count    │ Status   │
...

? Do you want to proceed with sending outreach emails? (y/N)
```

---

## 7. The Safety Checkpoint — Detailed Walkthrough

Between Stage 3 and Stage 4, the pipeline **always pauses** for your review. This is a hard gate — it cannot be skipped unless you use `--dry-run`.

### What You See

A summary table followed by a confirmation prompt:

```
? Do you want to proceed with sending outreach emails? (y/N)
```

> The default is **N** (No). Pressing Enter without typing anything = abort.

### Your Options

| Input | What Happens |
|---|---|
| `y` then Enter | Stage 4 fires — emails are sent to all verified contacts |
| `n` then Enter | Pipeline aborts gracefully. State is saved. Resume later with `--resume`. |
| Enter (no input) | Same as `n` — pipeline aborts |
| Ctrl+C | Same as `n` — pipeline aborts and saves state |

### When to Say No

- The verified email count looks unexpectedly high or low
- You want to first inspect `logs/activity.log` for suspicious entries
- You want to review `pipeline_state.json` to see exactly who will be emailed
- Your sending domain isn't fully warmed up yet

### Inspecting Contacts Before Confirming

Open `pipeline_state.json` to review the full enriched contacts list:

```bash
# Windows PowerShell
Get-Content pipeline_state.json | ConvertFrom-Json | Select-Object -ExpandProperty enrichedContacts | Format-Table name, title, company, email

# macOS/Linux
cat pipeline_state.json | python3 -m json.tool | grep -A4 '"email"'
```

---

## 8. Testing Everything

### Test 1 — Validate Config (No API Calls)

```bash
node --input-type=module --eval "
import { loadConfig } from './config.js';
const cfg = loadConfig();
console.log('✔ Config valid');
console.log('  Ocean.io key:', cfg.OCEAN_IO_API_KEY.slice(0,8) + '...');
console.log('  Prospeo key:', cfg.PROSPEO_API_KEY.slice(0,8) + '...');
console.log('  Brevo key:', cfg.BREVO_API_KEY.slice(0,8) + '...');
console.log('  Sender:', cfg.SENDER_NAME, '<' + cfg.SENDER_EMAIL + '>');
"
```

### Test 2 — Module Import Check (No API Calls)

```bash
node --input-type=module --eval "
import './config.js';
import './utils/logger.js';
import './utils/limiter.js';
import './utils/state.js';
import './services/ocean.js';
import './services/prospeo.js';
import './services/brevo.js';
console.log('✔ All 7 modules import successfully');
"
```

### Test 3 — CLI Commands Work

```bash
# Verify CLI loads and shows help
node index.js --help

# Verify subcommand help
node index.js run --help

# Verify status command (works even with no state)
node index.js status

# Verify clear command
node index.js clear
```

### Test 4 — Rate Limiter Unit Test

```bash
node --input-type=module --eval "
import { initLimiter, initConcurrency, parallelMap } from './utils/limiter.js';

initLimiter({ RATE_LIMIT_RPS: 10, GLOBAL_TIMEOUT_MS: 5000, MAX_RETRY_ATTEMPTS: 1 });
initConcurrency(5);

const items = [1, 2, 3, 4, 5];
const { results, errors } = await parallelMap(
  items,
  async (n) => {
    if (n === 3) throw new Error('Simulated failure on item 3');
    return n * 2;
  },
  { label: 'test' }
);

console.log('Results:', results);   // [2, 4, 8, 10]
console.log('Errors:', errors.length);  // 1 (item 3 failed, rest succeeded)
console.log('✔ parallelMap fault isolation works correctly');
"
```

Expected output:
```
Results: [ 2, 4, 8, 10 ]
Errors: 1
✔ parallelMap fault isolation works correctly
```

### Test 5 — State Persistence Test

```bash
node --input-type=module --eval "
import { loadState, saveState, clearState } from './utils/state.js';

// Write
const state = loadState();
state.seedDomain = 'test.com';
state.currentStage = 2;
state.lookalikesDomains = ['a.com', 'b.com'];
saveState(state);
console.log('✔ State saved');

// Read back
const loaded = loadState();
console.log('Seed domain:', loaded.seedDomain);        // test.com
console.log('Stage:', loaded.currentStage);             // 2
console.log('Domains:', loaded.lookalikesDomains);      // ['a.com', 'b.com']

// Clean up
clearState();
console.log('✔ State cleared — pipeline_state.json removed');
"
```

### Test 6 — Logger Test

```bash
node --input-type=module --eval "
import log from './utils/logger.js';
log.info('This is an info message');
log.success('This is a success message');
log.warn('This is a warning');
log.error('This is an error', new Error('test error'));
log.stage(1, 'TEST STAGE');
console.log('✔ Check logs/ directory for output files');
"
```

Check that `logs/activity.log` and `logs/error.log` were created:

```bash
# Windows
dir logs\

# macOS/Linux
ls -la logs/
```

### Test 7 — Full Dry Run (Live API Calls, No Emails)

This is the recommended test before committing to a real run. It calls Stage 1 (Ocean.io) and Stages 2 & 3 (Prospeo) for real, but skips Stage 4 (no emails sent):

```bash
node index.js run yourtargetdomain.com --dry-run
```

Verify:
- The banner prints correctly
- Stage 1 returns some lookalike domains
- Stage 2 identifies some decision-makers
- Stage 3 resolves some verified emails
- "dry-run flag set — skipping email dispatch" appears
- `pipeline_state.json` is created with real data
- `logs/activity.log` has timestamped entries

### Test 8 — Resume After Abort

1. Run the pipeline:
   ```bash
   node index.js run stripe.com
   ```
2. When the safety checkpoint appears, type `n` to abort
3. Confirm `pipeline_state.json` exists:
   ```bash
   # Windows
   Test-Path pipeline_state.json   # should output True
   
   # macOS/Linux
   ls pipeline_state.json
   ```
4. Resume:
   ```bash
   node index.js run stripe.com --resume
   ```
5. Verify it skips Stages 1–3 and goes straight to the checkpoint again

### Test 9 — Single Email Send Test

Before running a batch, verify Brevo is wired up correctly by sending a single test email to yourself:

```bash
node --input-type=module --eval "
import { loadConfig } from './config.js';
import { initLimiter, initConcurrency } from './utils/limiter.js';
import { sendOutreachEmail } from './services/brevo.js';

const cfg = loadConfig();
initLimiter(cfg);
initConcurrency(1);

const result = await sendOutreachEmail(
  {
    email: cfg.SENDER_EMAIL,      // send to yourself for testing
    name: 'Test User',
    firstName: 'Test',
    title: 'CEO',
    company: 'Test Corp',
    domain: 'testcorp.com'
  },
  {
    apiKey: cfg.BREVO_API_KEY,
    senderEmail: cfg.SENDER_EMAIL,
    senderName: cfg.SENDER_NAME
  },
  0
);

console.log('✔ Email sent! messageId:', result.messageId);
"
```

Check your inbox for the test email. If it arrives, Brevo is configured correctly.

### Test 10 — Complete End-to-End Smoke Test Checklist

Run through this checklist before your first live run:

```
[ ] node --version           → ≥ 18.x.x
[ ] npm install              → 0 vulnerabilities
[ ] .env exists              → cp .env.example .env
[ ] All API keys filled      → node config check passes
[ ] All modules import       → Test 2 passes
[ ] Dry run completes        → Test 7 passes
[ ] logs/ dir created        → logs/activity.log exists
[ ] Brevo test email sent    → Test 9 → check inbox
[ ] State save/load works    → Test 5 passes
[ ] Resume flow works        → Test 8 passes
```

---

## 9. Crash Recovery & Resume

### What Is Saved

The engine saves `pipeline_state.json` after completing each stage. This file contains:

- The seed domain
- Which stage was last completed
- All data collected in previous stages
- Resume cursors (exact index to start from in each stage)
- All errors that occurred

### How to Resume

If the pipeline crashes (network failure, Ctrl+C, power loss, etc.):

```bash
# Check what state was saved
node index.js status

# Resume from checkpoint
node index.js run yourdomain.com --resume
```

The pipeline will:
1. Load `pipeline_state.json`
2. Skip any already-completed stages
3. Continue from the exact index recorded in the cursor
4. Protect you from re-spending API credits

### When NOT to Resume

If you want to start completely fresh (new domain, or data was bad):

```bash
node index.js clear
node index.js run newdomain.com
```

### Manual State Inspection

```bash
# Pretty-print the saved state
node --input-type=module --eval "
import fs from 'fs';
const state = JSON.parse(fs.readFileSync('pipeline_state.json','utf8'));
console.log('Domain:', state.seedDomain);
console.log('Stage:', state.currentStage);
console.log('Domains found:', state.lookalikesDomains.length);
console.log('Decision makers:', state.decisionMakers.length);
console.log('Verified emails:', state.enrichedContacts.length);
console.log('Emails sent:', state.emailsSent.length);
"
```

---

## 10. Reading Logs & Diagnostics

### Log Files

| File | Created | Contains |
|---|---|---|
| `logs/activity.log` | On first run | All timestamped progress messages |
| `logs/error.log` | On first warning/error | Warnings, errors, stack traces |
| `pipeline_state.json` | During each run | Full pipeline state and data |

### Reading Logs

```bash
# View last 50 lines of activity log (Windows PowerShell)
Get-Content logs\activity.log -Tail 50

# View all errors
Get-Content logs\error.log

# macOS/Linux
tail -50 logs/activity.log
cat logs/error.log
```

### Understanding Error Log Entries

```
[2026-01-07T08:30:15.123Z] ⚠  Stage 2 — decision makers [12] failed: Request failed with status code 429
[2026-01-07T08:30:15.456Z] ⚠  prospeo/domain-search [badcompany.io] — retryable error (429). Retrying in 2.3s (attempt 1/3)…
[2026-01-07T08:30:17.789Z] ⚠  Stage 3 [linkedin.com/in/xyz]: email=catch-all@domain.com, status=catch-all
```

- First line: Item-level failure logged by `parallelMap`
- Second line: Rate limit hit, retrying automatically
- Third line: Email excluded due to catch-all status

### Enabling Verbose Debug Logs

```bash
# Windows PowerShell
$env:DEBUG="1"; node index.js run stripe.com

# macOS/Linux
DEBUG=1 node index.js run stripe.com
```

Debug mode adds trace-level messages like:
```
[timestamp] 🐛 Ocean.io — requesting page 2 (per_page=50)
[timestamp] 🐛 prospeo/domain-search [acme.com] → 200
[timestamp] 🐛 Pipeline state saved.
```

---

## 11. Troubleshooting Common Errors

### ❌ "Environment validation failed"

```
❌  Environment validation failed:
  • OCEAN_IO_API_KEY: OCEAN_IO_API_KEY is required
```

**Fix:** Open `.env` and add the missing value. Make sure there are no quotes around the value:
```ini
# WRONG
OCEAN_IO_API_KEY="abc123"

# CORRECT
OCEAN_IO_API_KEY=abc123
```

---

### ❌ "Request failed with status code 401"

**Cause:** Invalid API key.

**Fix:**
1. Double-check the key in your `.env` matches what's in the provider dashboard
2. Make sure there are no extra spaces or characters
3. Regenerate the key in the provider dashboard if needed

---

### ❌ "Request failed with status code 403"

**Cause:** Account restrictions (Brevo sender not verified, or Ocean.io needs a paid plan).

**Fix for Brevo:** Ensure your sender email is verified in Brevo's dashboard under Settings → Senders & IP → Senders.

**Fix for Ocean.io:** The `/companies/similar` endpoint may require a paid subscription.

---

### ❌ Ocean.io Returns 0 Domains

**Cause:** The seed domain is too niche, or no lookalikes exist in Ocean.io's database.

**Fix:**
- Try a larger/more mainstream seed domain
- Check that your Ocean.io account has API access enabled
- Verify the domain is spelled correctly (no `https://` prefix, no trailing `/`)

---

### ❌ Prospeo Returns 0 Decision-Makers

**Cause:** Company is too small, domain is incorrect, or no senior profiles are indexed.

**Expected behaviour:** The pipeline logs a warning and continues with the next domain. Zero results from a single domain is normal.

---

### ❌ "ECONNRESET" or "ETIMEDOUT"

**Cause:** Intermittent network issue.

**Fix:** The engine retries automatically up to `MAX_RETRY_ATTEMPTS` times with exponential backoff. If it keeps failing, check your internet connection. You can increase the timeout:

```ini
GLOBAL_TIMEOUT_MS=30000
MAX_RETRY_ATTEMPTS=5
```

---

### ❌ Brevo Email Not Arriving

**Check list:**
1. Check spam/junk folder
2. Verify the sender email is confirmed in Brevo → Settings → Senders
3. Verify the domain has SPF and DKIM DNS records
4. Check Brevo's sending logs in dashboard → Email → Log
5. Make sure you're not on the free tier's daily limit (300/day)

---

### ❌ "No active pipeline state found" on `status`

**Cause:** No `pipeline_state.json` exists — no pipeline has been run yet, or it was cleared.

**Fix:** Run the pipeline first:
```bash
node index.js run yourdomain.com
```

---

### ❌ `pipeline_state.json` already exists for a different domain

**Cause:** A previous run used a different seed domain.

**Fix:** Clear the old state first:
```bash
node index.js clear
node index.js run newdomain.com
```

---

## 12. Tuning Performance

### For Speed (high API credit budget, reliable connection)

```ini
RATE_LIMIT_RPS=10
CONCURRENCY_LIMIT=20
GLOBAL_TIMEOUT_MS=5000
MAX_RETRY_ATTEMPTS=2
```

### For Reliability (limited credits, unstable connection)

```ini
RATE_LIMIT_RPS=2
CONCURRENCY_LIMIT=5
GLOBAL_TIMEOUT_MS=20000
MAX_RETRY_ATTEMPTS=5
```

### For Free-Tier API Limits (conservative)

```ini
RATE_LIMIT_RPS=1
CONCURRENCY_LIMIT=2
GLOBAL_TIMEOUT_MS=15000
MAX_RETRY_ATTEMPTS=3
```

---

## 13. Extending the Pipeline

### Add a New Data Enrichment Stage

1. Create `services/myservice.js` with a named export:
   ```javascript
   export async function enrichContact(contact, apiKey) {
     // call your API
     return { ...contact, phoneNumber: "+1..." };
   }
   ```

2. In `index.js`, add the stage between Stage 3 and the safety checkpoint:
   ```javascript
   import { enrichContact } from './services/myservice.js';
   // ...
   if (state.currentStage < 3.5) {
     // loop through enrichedContacts, call enrichContact()
     state.currentStage = 3.5;
     saveState(state);
   }
   ```

3. Rate limiting, logging, and fault isolation are already available — no wiring needed.

### Swap Out a Provider

To swap Brevo for SendGrid:
1. Create `services/sendgrid.js` implementing the same function signature:
   ```javascript
   export async function sendBatch(contacts, senderCfg, startIdx) { ... }
   ```
2. In `index.js`, change one import line:
   ```javascript
   // import { sendBatch } from './services/brevo.js';
   import { sendBatch } from './services/sendgrid.js';
   ```

### Add More Email Templates

In `services/brevo.js`, add objects to the `EMAIL_TEMPLATES` array:

```javascript
EMAIL_TEMPLATES.push({
  subject: "Your new subject, {{firstName}}",
  htmlContent: `<p>Your new template with {{company}} and {{title}}.</p>`
});
```

Templates rotate round-robin automatically.

---

## 14. Project File Reference

```
Round_0/
│
├── index.js              ← Start here — CLI + pipeline orchestrator
├── config.js             ← Env validation (Zod schema)
├── package.json          ← Dependencies and project metadata
├── .env.example          ← Template — copy to .env and fill keys
├── .env                  ← Your real secrets (never commit this)
├── .gitignore            ← Excludes .env, logs/, node_modules/
│
├── services/
│   ├── ocean.js          ← Stage 1: Ocean.io lookalike sourcing
│   ├── prospeo.js        ← Stage 2 & 3: Decision makers + emails
│   └── brevo.js          ← Stage 4: Transactional email dispatch
│
├── utils/
│   ├── limiter.js        ← Rate limiter + semaphore + retry wrapper
│   ├── logger.js         ← Coloured stdout + file logging
│   └── state.js          ← JSON state persistence (crash recovery)
│
├── logs/                 ← Created automatically on first run
│   ├── activity.log      ← All progress messages
│   └── error.log         ← Warnings + errors + stack traces
│
├── pipeline_state.json   ← Created during run (resume checkpoint)
│
├── README.md             ← Architecture overview + quick start
├── API_DOCS.md           ← Full API endpoint + schema reference
├── INTERVIEW.md          ← Technical interview Q&A playbook
└── USER_GUIDE.md         ← This file — complete usage guide
```

### Which File to Edit for What

| I want to… | File to edit |
|---|---|
| Change API keys | `.env` |
| Add a new email template | `services/brevo.js` → `EMAIL_TEMPLATES` |
| Change which titles are "C-suite" | `services/prospeo.js` → `SENIORITY_KEYWORDS` |
| Change retry/timeout behaviour | `.env` → `MAX_RETRY_ATTEMPTS`, `GLOBAL_TIMEOUT_MS` |
| Change rate limits | `.env` → `RATE_LIMIT_RPS`, `CONCURRENCY_LIMIT` |
| Add a new pipeline stage | `index.js` (orchestrator) + new `services/` file |
| Change the safety checkpoint prompt | `index.js` → `confirmGate()` function |
| Change what gets logged | `utils/logger.js` |
| Add new env vars | `config.js` (Zod schema) + `.env.example` |

---

*User Guide for Outreach Pipeline Engine v1.0.0*
