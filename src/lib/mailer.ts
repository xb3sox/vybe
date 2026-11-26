import "server-only"; // [B22] never allow this module into a client bundle

// ---------- transactional email seam [R67/A5-H1] ----------
// The single choke point ALL transactional email flows through (email
// verification today; booking receipts / suspension notices later). NO real
// transport exists in this repo yet: production wires an SMTP/provider
// transport inside sendMail() HERE only — an ops task that needs an external
// account, so it is a documented Ask-First residual, not a code TODO. Zero
// new dependencies by design (no nodemailer): the DEV LOG transport below is
// the entire delivery story until that residual is executed.

export const VERIFY_TTL_MS = 24 * 60 * 60_000; // 24h — mirrors the UI copy

export interface SentMail {
  to: string;
  subject: string;
  bodyText: string;
}

// [R26 review W1 precedent] the dev shortcut is EXPLICIT OPT-IN, not a bare
// NODE_ENV gate: NODE_ENV !== "production" is true on every staging/preview
// origin that runs the dev server, and a bare gate would hand working tokens
// to any requester there. VYBE_DEV_RESET_TOKENS=1 is set only in this
// sandbox's .env (and the test orchestrator's env) — absent anywhere else.
// [R67] ONE gate now covers ALL dev token surfacing (reset + verify): the
// thing being gated is identical in both flows (a working single-use
// credential appearing in an HTTP response / log line on a non-production
// origin), so a second flag would only double the chance one of them is left
// set somewhere it should not be. The env var keeps its historical RESET name
// rather than churning every environment that already sets it.
export function devMailTokensEnabled(): boolean {
  return process.env.VYBE_DEV_RESET_TOKENS === "1" && process.env.NODE_ENV !== "production";
}

export function buildVerificationEmail(verifyUrl: string): {
  subject: string;
  bodyText: string;
} {
  return {
    subject: "Verify your VYBE email",
    bodyText: [
      "Welcome to VYBE.",
      "",
      "Confirm your email address by opening this link:",
      verifyUrl,
      "",
      "The link works once and expires in 24 hours.",
      "If you did not sign up for VYBE, you can safely ignore this email.",
    ].join("\n"),
  };
}

export async function sendMail(mail: SentMail): Promise<void> {
  // DEV LOG transport — console.log BY DESIGN (a delivery trace, not a fault;
  // the repo's no-console-error-spam rule targets failures, and this is not
  // one). Raw token/URL logging rule: the body (which contains the verify
  // link) is appended ONLY when the dev-token opt-in above is active —
  // otherwise the body is suppressed so raw credentials never land in logs
  // on any origin that has not explicitly opted in.
  if (devMailTokensEnabled()) {
    console.log(
      `[vybe-mailer] to=${mail.to} subject=${mail.subject}\n${mail.bodyText}\n[vybe-mailer] dev log transport — no real transport is wired`
    );
  } else {
    console.log(
      `[vybe-mailer] to=${mail.to} subject=${mail.subject} (body suppressed — no transport wired)`
    );
  }
}
