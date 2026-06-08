// ═══════════════════════════════════════════════════════════════
// services/brevo.js — Stage 4: Automated Outreach via Brevo
// ═══════════════════════════════════════════════════════════════
//
// Sends personalised, contextually-aware cold outreach emails
// through the Brevo Transactional Email API (v3).
//
// Each email is individually templated with the contact's name,
// corporate title, and company domain to maximise engagement.
//
// Brevo API reference:
//   POST https://api.brevo.com/v3/smtp/email
//   Auth: api-key header
// ═══════════════════════════════════════════════════════════════

import { throttledRequest } from "../utils/limiter.js";
import log from "../utils/logger.js";

const BREVO_BASE = "https://api.brevo.com/v3";

// ── Email Copywriting Templates ─────────────────────────────
// Multiple variants are rotated to reduce spam-filter pattern
// matching and improve deliverability across the batch.

const EMAIL_TEMPLATES = [
  {
    subject: "Quick question, {{firstName}}",
    htmlContent: `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; color: #1a1a2e; max-width: 600px; line-height: 1.7;">
        <p>Hi {{firstName}},</p>

        <p>I came across <strong>{{company}}</strong> while researching companies in your space
        and was impressed by the work your team is doing.</p>

        <p>As {{title}} at {{company}}, you're likely navigating challenges around
        scaling operations, streamlining workflows, and staying ahead of market shifts.
        These are exactly the kinds of problems we help solve.</p>

        <p>Would it make sense to connect for a brief 15-minute call this week to explore
        whether there's a fit? Happy to work around your schedule.</p>

        <p>Looking forward to hearing from you.</p>

        <p style="margin-top: 24px;">
          Best regards,<br/>
          <strong>{{senderName}}</strong><br/>
          <span style="color: #6c757d; font-size: 13px;">{{senderEmail}}</span>
        </p>
      </div>
    `,
  },
  {
    subject: "{{company}} ↔ a potential partnership",
    htmlContent: `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; color: #1a1a2e; max-width: 600px; line-height: 1.7;">
        <p>Hello {{firstName}},</p>

        <p>I noticed that <strong>{{company}}</strong> has been making exciting moves
        in the industry — congratulations on the momentum.</p>

        <p>Given your role as {{title}}, I thought you might be interested in a conversation
        about how we've helped similar companies unlock measurable growth through
        smarter outreach and operational tooling.</p>

        <p>No long pitch — just a candid 10-minute chat to see if there's mutual value.
        Would Tuesday or Thursday work on your end?</p>

        <p style="margin-top: 24px;">
          Cheers,<br/>
          <strong>{{senderName}}</strong><br/>
          <span style="color: #6c757d; font-size: 13px;">{{senderEmail}}</span>
        </p>
      </div>
    `,
  },
  {
    subject: "Thought this might resonate, {{firstName}}",
    htmlContent: `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; color: #1a1a2e; max-width: 600px; line-height: 1.7;">
        <p>Hi {{firstName}},</p>

        <p>While exploring companies similar to yours, <strong>{{company}}</strong> stood out.
        Your trajectory in the market is impressive, and I think there's an opportunity
        worth discussing.</p>

        <p>In your position as {{title}}, you're likely evaluating new tools and
        partnerships that can drive efficiency at scale. I'd love to share a few
        insights that have resonated with leaders in similar roles.</p>

        <p>Open to a quick call? I promise to be respectful of your time.</p>

        <p style="margin-top: 24px;">
          Warm regards,<br/>
          <strong>{{senderName}}</strong><br/>
          <span style="color: #6c757d; font-size: 13px;">{{senderEmail}}</span>
        </p>
      </div>
    `,
  },
];

// ── Template Interpolation ──────────────────────────────────

/**
 * Replace all `{{variable}}` placeholders in a string.
 */
function interpolate(template, vars) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? "");
}

/**
 * Pick a template variant based on index (round-robin rotation).
 */
function pickTemplate(index) {
  return EMAIL_TEMPLATES[index % EMAIL_TEMPLATES.length];
}

// ── Public API ──────────────────────────────────────────────

/**
 * Send a personalised outreach email to a single verified contact.
 *
 * @param {{
 *   email: string,
 *   name: string,
 *   firstName: string,
 *   title: string,
 *   company: string,
 *   domain: string
 * }} contact
 * @param {{
 *   apiKey: string,
 *   senderEmail: string,
 *   senderName: string
 * }} senderConfig
 * @param {number} index – position in batch (for template rotation)
 * @returns {Promise<{ messageId: string, success: boolean }>}
 */
export async function sendOutreachEmail(contact, senderConfig, index = 0) {
  const template = pickTemplate(index);

  const vars = {
    firstName: contact.firstName || contact.name?.split(" ")[0] || "there",
    name: contact.name || "there",
    title: contact.title || "Leader",
    company: contact.company || contact.domain || "your company",
    domain: contact.domain || "",
    senderName: senderConfig.senderName,
    senderEmail: senderConfig.senderEmail,
  };

  const subject = interpolate(template.subject, vars);
  const htmlContent = interpolate(template.htmlContent, vars);

  log.debug(`Brevo — sending to ${contact.email} (${contact.company})`);

  const res = await throttledRequest(
    {
      method: "POST",
      url: `${BREVO_BASE}/smtp/email`,
      headers: {
        "api-key": senderConfig.apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      data: {
        sender: {
          name: senderConfig.senderName,
          email: senderConfig.senderEmail,
        },
        to: [
          {
            email: contact.email,
            name: contact.name || contact.firstName || contact.email,
          },
        ],
        subject,
        htmlContent,
        // Tag for Brevo analytics
        tags: ["outreach-pipeline", contact.domain || "unknown"],
      },
    },
    `brevo/send [${contact.email}]`
  );

  const messageId = res.data?.messageId || res.data?.message_id || null;
  log.success(`Brevo — email sent to ${contact.email} (messageId: ${messageId})`);

  return { messageId, success: true };
}

/**
 * Send outreach emails to an entire batch of verified contacts.
 * Each failure is isolated — a single failed send does not halt the batch.
 *
 * @param {Array} contacts   – enriched contact objects with verified emails
 * @param {object} senderCfg – { apiKey, senderEmail, senderName }
 * @param {number} startIdx  – resume cursor for crash recovery
 * @returns {Promise<{ sent: Array, failed: Array }>}
 */
export async function sendBatch(contacts, senderCfg, startIdx = 0) {
  const sent = [];
  const failed = [];

  for (let i = startIdx; i < contacts.length; i++) {
    const contact = contacts[i];

    try {
      const result = await sendOutreachEmail(contact, senderCfg, i);
      sent.push({ ...contact, messageId: result.messageId });
    } catch (err) {
      const message = err.response?.data?.message || err.message || String(err);
      log.warn(`Brevo — failed to send to ${contact.email}: ${message}`);
      failed.push({ ...contact, error: message });
    }
  }

  log.info(`Brevo — batch complete: ${sent.length} sent, ${failed.length} failed`);
  return { sent, failed };
}

export default { sendOutreachEmail, sendBatch };
