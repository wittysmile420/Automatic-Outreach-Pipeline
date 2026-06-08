#!/usr/bin/env node
// ═══════════════════════════════════════════════════════════════
// index.js — Outreach Pipeline Engine: CLI Entry Point
// ═══════════════════════════════════════════════════════════════
//
// Usage:
//   node index.js run <domain>          Run the full pipeline
//   node index.js run <domain> --resume Resume from last checkpoint
//   node index.js status                Show current pipeline state
//   node index.js clear                 Wipe saved state
//
// Pipeline:
//   [domain] → Stage 1 (Ocean.io)
//            → Stage 2 (Prospeo: Decision Makers)
//            → Stage 3 (Prospeo: Email Resolution)
//            → Safety Checkpoint (interactive Y/N)
//            → Stage 4 (Brevo: Email Dispatch)
// ═══════════════════════════════════════════════════════════════

import { Command } from "commander";
import Enquirer from "enquirer";
import Table from "cli-table3";
import pc from "picocolors";

import { loadConfig } from "./config.js";
import log from "./utils/logger.js";
import { initLimiter, initConcurrency } from "./utils/limiter.js";
import { loadState, saveState, clearState, canResume } from "./utils/state.js";
import { fetchLookalikes } from "./services/ocean.js";
import { fetchDecisionMakers, resolveEmailFromLinkedIn } from "./services/prospeo.js";
import { sendBatch } from "./services/brevo.js";

// ── CLI Setup ────────────────────────────────────────────────

const program = new Command();

program
  .name("outreach")
  .description(
    pc.bold("🚀 Automated Outreach Pipeline Engine\n") +
      "   One domain in → lookalikes, decision-makers, emails, outreach."
  )
  .version("1.0.0");

// ── Command: run ─────────────────────────────────────────────

program
  .command("run")
  .description("Execute the full outreach pipeline for a seed domain")
  .argument("<domain>", "Seed company domain (e.g. stripe.com)")
  .option("-r, --resume", "Resume from the last checkpoint if available")
  .option("--dry-run", "Run stages 1–3 but skip email dispatch")
  .action(async (domain, opts) => {
    try {
      await runPipeline(domain, opts);
    } catch (err) {
      log.error("Fatal pipeline error", err);
      process.exitCode = 1;
    }
  });

// ── Command: status ──────────────────────────────────────────

program
  .command("status")
  .description("Display current pipeline state")
  .action(() => {
    const state = loadState();
    if (!state.seedDomain) {
      console.log(pc.dim("No active pipeline state found."));
      return;
    }
    printSummaryTable(state);
  });

// ── Command: clear ───────────────────────────────────────────

program
  .command("clear")
  .description("Wipe saved pipeline state")
  .action(() => {
    clearState();
    console.log(pc.green("✔ Pipeline state cleared."));
  });

program.parse();

// ═══════════════════════════════════════════════════════════════
// PIPELINE ORCHESTRATOR
// ═══════════════════════════════════════════════════════════════

async function runPipeline(seedDomain, opts) {
  const startTime = Date.now();

  // ── Boot ────────────────────────────────────────────────
  printBanner();
  const cfg = loadConfig();
  initLimiter(cfg);
  initConcurrency(cfg.CONCURRENCY_LIMIT);

  // ── State: load or initialise ──────────────────────────
  let state;

  if (opts.resume && canResume(seedDomain)) {
    state = loadState();
    log.info(
      `Resuming pipeline for "${seedDomain}" from stage ${state.currentStage}`
    );
  } else {
    clearState(); // wipe any old cache if not resuming
    state = loadState(); // get empty defaults
    state.seedDomain = seedDomain;
    state.currentStage = 0;
    state.completedAt = null;
    saveState(state);
    log.info(`Starting fresh pipeline for seed domain: ${seedDomain}`);
  }

  // ─────────────────────────────────────────────────────────
  // STAGE 1: Ocean.io — Lookalike Company Sourcing
  // ─────────────────────────────────────────────────────────
  if (state.currentStage < 1) {
    log.stage(1, "LOOKALIKE COMPANY SOURCING (Ocean.io)");

    try {
      const domains = await fetchLookalikes(
        seedDomain,
        cfg.OCEAN_IO_API_KEY,
        cfg.OCEAN_MAX_PAGES,
        cfg.OCEAN_LIMIT_PER_PAGE
      );
      state.lookalikesDomains = domains;
      state.currentStage = 1;
      saveState(state);
    } catch (err) {
      log.error("Stage 1 failed — saving state for resume.", err);
      state.stageErrors.stage1.push(err.message);
      saveState(state);
      throw err;
    }
  } else {
    log.info("Stage 1 already completed — skipping.");
  }

  if (state.lookalikesDomains.length === 0) {
    log.warn("No lookalike domains found. Pipeline cannot proceed.");
    return;
  }

  // ─────────────────────────────────────────────────────────
  // STAGE 2: Prospeo — Decision-Maker Scoping
  // Runs SEQUENTIALLY with a per-request pause to stay within
  // Prospeo's rate limit. Caps at MAX_DOMAINS_STAGE2 domains
  // to protect free-tier credits.
  // ─────────────────────────────────────────────────────────
  if (state.currentStage < 2) {
    log.stage(2, "DECISION-MAKER SCOPING (Prospeo)");

    // Cap to avoid burning all API credits on one run
    const MAX_DOMAINS_STAGE2 = cfg.MAX_DOMAINS_STAGE2 ?? 50;
    // ms to wait between each Prospeo request (1200ms ≈ safe for 1 req/sec free tier)
    const STAGE2_PAUSE_MS = cfg.STAGE2_PAUSE_MS ?? 1200;

    const domainsToProcess = state.lookalikesDomains
      .slice(state.cursors.stage2Index, MAX_DOMAINS_STAGE2);

    log.info(
      `Stage 2 — processing ${domainsToProcess.length} domains ` +
        `(cap: ${MAX_DOMAINS_STAGE2}, sequential, ${STAGE2_PAUSE_MS}ms between requests)`
    );

    const seen = new Set(state.decisionMakers.map((m) => m.linkedinUrl));
    let s2Succeeded = 0;
    let s2Failed = 0;

    for (let i = 0; i < domainsToProcess.length; i++) {
      const domain = domainsToProcess[i];
      try {
        let makers = await fetchDecisionMakers(domain, cfg.PROSPEO_API_KEY);
        if (cfg.MAX_CONTACTS_PER_DOMAIN) {
          makers = makers.slice(0, cfg.MAX_CONTACTS_PER_DOMAIN);
        }
        for (const maker of makers) {
          const key = maker.linkedinUrl || `${maker.name}|${domain}`;
          if (!seen.has(key)) {
            state.decisionMakers.push(maker);
            seen.add(key);
          }
        }
        s2Succeeded++;
        log.info(
          `Stage 2 [${i + 1}/${domainsToProcess.length}] ${domain}: ` +
            `${makers.length} contacts found`
        );
      } catch (err) {
        s2Failed++;
        state.stageErrors.stage2.push(`${domain}: ${err.message}`);
        log.warn(`Stage 2 [${i + 1}/${domainsToProcess.length}] ${domain}: FAILED — ${err.message}`);
        
        if (err.message.includes('429') || err.message.toLowerCase().includes('rate limit')) {
          log.warn(`Stage 2 — Prospeo API rate/credit limit hit. Stopping Stage 2 early.`);
          break;
        }
      }

      // Save checkpoint every 10 domains so we can resume mid-stage
      if ((i + 1) % 10 === 0) {
        state.cursors.stage2Index = i + 1;
        saveState(state);
      }

      // Throttle: pause between requests (skip on last item)
      if (i < domainsToProcess.length - 1) {
        await sleep(STAGE2_PAUSE_MS);
      }
    }

    state.cursors.stage2Index = domainsToProcess.length;
    state.currentStage = 2;
    saveState(state);

    log.success(
      `Stage 2 complete — ${state.decisionMakers.length} decision-makers identified. ` +
        `(${s2Succeeded} domains ok, ${s2Failed} failed)`
    );
  } else {
    log.info("Stage 2 already completed — skipping.");
  }

  if (state.decisionMakers.length === 0) {
    log.warn("No decision-makers found. Pipeline cannot proceed.");
    return;
  }

  // ─────────────────────────────────────────────────────────
  // STAGE 3: Prospeo — Email Resolution
  // Runs SEQUENTIALLY for the same rate-limit reasons as Stage 2.
  // ─────────────────────────────────────────────────────────
  if (state.currentStage < 3) {
    log.stage(3, "PROFESSIONAL EMAIL RESOLUTION (Prospeo)");

    // ms to wait between each enrich-person call
    const STAGE3_PAUSE_MS = cfg.STAGE3_PAUSE_MS ?? 1200;

    // Only process contacts that have a LinkedIn URL, continuing from cursor
    let withLinkedIn = state.decisionMakers
      .slice(state.cursors.stage3Index)
      .filter((m) => m.linkedinUrl);

    if (cfg.MAX_EMAILS_STAGE3) {
      withLinkedIn = withLinkedIn.slice(0, cfg.MAX_EMAILS_STAGE3);
    }

    log.info(
      `Stage 3 — resolving emails for ${withLinkedIn.length} contacts ` +
        `(sequential, ${STAGE3_PAUSE_MS}ms between requests)`
    );

    let s3Verified = 0;
    let s3Unverified = 0;
    let s3Failed = 0;

    for (let i = 0; i < withLinkedIn.length; i++) {
      const maker = withLinkedIn[i];
      try {
        const result = await resolveEmailFromLinkedIn(
          maker.linkedinUrl,
          cfg.PROSPEO_API_KEY
        );
        const enriched = { ...maker, ...result };

        if (enriched.email && enriched.verified) {
          state.enrichedContacts.push(enriched);
          s3Verified++;
          log.info(
            `Stage 3 [${i + 1}/${withLinkedIn.length}] ✔ ${maker.name} <${enriched.email}>`
          );
        } else {
          s3Unverified++;
          const reason = enriched.email
            ? `status=${enriched.status}`
            : "no email found";
          log.warn(
            `Stage 3 [${i + 1}/${withLinkedIn.length}] ⊘ ${maker.name}: excluded (${reason})`
          );
          state.stageErrors.stage3.push(
            `${maker.linkedinUrl}: email=${enriched.email || "null"}, status=${enriched.status}`
          );
        }
      } catch (err) {
        s3Failed++;
        state.stageErrors.stage3.push(`${maker.linkedinUrl}: ${err.message}`);
        log.warn(`Stage 3 [${i + 1}/${withLinkedIn.length}] ${maker.name}: FAILED — ${err.message}`);
        
        if (err.message.includes('429') || err.message.toLowerCase().includes('rate limit')) {
          log.warn(`Stage 3 — Prospeo API rate/credit limit hit. Stopping Stage 3 early.`);
          break;
        }
      }

      // Save checkpoint every 10 contacts
      if ((i + 1) % 10 === 0) {
        state.cursors.stage3Index = state.cursors.stage3Index + i + 1;
        saveState(state);
      }

      // Throttle: pause between requests (skip on last item)
      if (i < withLinkedIn.length - 1) {
        await sleep(STAGE3_PAUSE_MS);
      }
    }

    state.cursors.stage3Index =
      state.cursors.stage3Index + withLinkedIn.length;
    state.currentStage = 3;
    saveState(state);

    log.success(
      `Stage 3 complete — ${state.enrichedContacts.length} verified emails. ` +
        `(${s3Verified} verified, ${s3Unverified} unverifiable, ${s3Failed} failed)`
    );
  } else {
    log.info("Stage 3 already completed — skipping.");
  }

  // ─────────────────────────────────────────────────────────
  // SAFETY CHECKPOINT — Interactive Confirmation
  // ─────────────────────────────────────────────────────────
  log.stage("⛨", "SAFETY SUMMARY CHECKPOINT");
  printSummaryTable(state);

  if (state.enrichedContacts.length === 0) {
    log.warn("No verified contacts to email. Pipeline complete (no outreach sent).");
    state.completedAt = new Date().toISOString();
    saveState(state);
    return;
  }

  if (opts.dryRun) {
    log.info("--dry-run flag set — skipping email dispatch.");
    state.completedAt = new Date().toISOString();
    saveState(state);
    printElapsed(startTime);
    return;
  }

  const proceed = await confirmGate();

  if (!proceed) {
    log.warn("User aborted at safety checkpoint. State saved for later resume.");
    saveState(state);
    return;
  }

  // ─────────────────────────────────────────────────────────
  // STAGE 4: Brevo — Automated Email Dispatch
  // ─────────────────────────────────────────────────────────
  if (state.currentStage < 4) {
    log.stage(4, "AUTOMATED OUTREACH DISPATCH (Brevo)");

    const senderCfg = {
      apiKey: cfg.BREVO_API_KEY,
      senderEmail: cfg.SENDER_EMAIL,
      senderName: cfg.SENDER_NAME,
    };

    const { sent, failed } = await sendBatch(
      state.enrichedContacts,
      senderCfg,
      state.cursors.stage4Index
    );

    state.emailsSent.push(...sent);
    state.emailsFailed.push(...failed);
    state.stageErrors.stage4.push(
      ...failed.map((f) => `${f.email}: ${f.error}`)
    );
    state.cursors.stage4Index = state.enrichedContacts.length;
    state.currentStage = 4;
    state.completedAt = new Date().toISOString();
    saveState(state);

    log.success(
      `Stage 4 complete — ${sent.length} emails dispatched, ${failed.length} failed.`
    );
  } else {
    log.info("Stage 4 already completed — skipping.");
  }

  // ── Final Report ───────────────────────────────────────────
  printFinalReport(state);
  printElapsed(startTime);

  // Optionally clear state on full success
  if (state.emailsFailed.length === 0) {
    clearState();
  }
}

// ═══════════════════════════════════════════════════════════════
// UI HELPERS
// ═══════════════════════════════════════════════════════════════

function printBanner() {
  console.log(
    pc.bold(
      pc.cyan(`
   ╔═══════════════════════════════════════════════════════╗
   ║   🚀  OUTREACH PIPELINE ENGINE  v1.0.0               ║
   ║   Automated cold-outreach from a single domain       ║
   ╚═══════════════════════════════════════════════════════╝
`)
    )
  );
}

function printSummaryTable(state) {
  const table = new Table({
    head: [
      pc.bold(pc.white("Metric")),
      pc.bold(pc.white("Count")),
      pc.bold(pc.white("Status")),
    ],
    colWidths: [40, 10, 18],
    style: { head: [], border: ["cyan"] },
  });

  const domainCount = state.lookalikesDomains?.length ?? 0;
  const makerCount = state.decisionMakers?.length ?? 0;
  const emailCount = state.enrichedContacts?.length ?? 0;
  const sentCount = state.emailsSent?.length ?? 0;

  table.push(
    ["Lookalike companies (Stage 1)", domainCount, domainCount > 0 ? pc.green("✔") : pc.dim("—")],
    ["C-suite/VP profiles (Stage 2)", makerCount, makerCount > 0 ? pc.green("✔") : pc.dim("—")],
    ["Verified email addresses (Stage 3)", emailCount, emailCount > 0 ? pc.green("✔") : pc.dim("—")],
    ["Outreach emails sent (Stage 4)", sentCount, sentCount > 0 ? pc.green("✔") : pc.dim("—")]
  );

  console.log("\n" + table.toString() + "\n");

  // Show error summary if any
  const totalErrors = Object.values(state.stageErrors || {}).flat().length;
  if (totalErrors > 0) {
    console.log(
      pc.yellow(`  ⚠  ${totalErrors} non-fatal errors logged — see logs/error.log\n`)
    );
  }
}

function printFinalReport(state) {
  console.log(
    pc.bold(
      pc.green(`
  ╔═══════════════════════════════════════════════════════╗
  ║                ✔  PIPELINE COMPLETE                  ║
  ╠═══════════════════════════════════════════════════════╣
  ║  Seed Domain     : ${(state.seedDomain || "").padEnd(33)}║
  ║  Emails Sent     : ${String(state.emailsSent.length).padEnd(33)}║
  ║  Emails Failed   : ${String(state.emailsFailed.length).padEnd(33)}║
  ║  Completed At    : ${(state.completedAt || "").padEnd(33)}║
  ╚═══════════════════════════════════════════════════════╝
`)
    )
  );
}

function printElapsed(startTime) {
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(pc.dim(`  ⏱  Total execution time: ${elapsed}s\n`));
}

/** Simple async sleep helper used between sequential API calls */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function confirmGate() {
  try {
    const enquirer = new Enquirer();
    const response = await enquirer.prompt({
      type: "confirm",
      name: "proceed",
      message: pc.bold(
        "Do you want to proceed with sending outreach emails?"
      ),
      initial: false,
    });
    return response.proceed;
  } catch {
    // User pressed Ctrl+C or escaped
    return false;
  }
}
