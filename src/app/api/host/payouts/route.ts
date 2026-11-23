import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  ok,
  fail,
  handleError,
  rateLimit,
  centsToDollars,
  dollarsToCents,
  isDollars2dp,
  PayoutError, // [B17][A1-9] hoisted into lib/api-helpers
} from "@/lib/api-helpers";
import { requireUser, isHostRole } from "@/lib/auth";
import { hostShareCents } from "@/lib/constants";
import { payoutSums, maskDestination } from "@/lib/payouts";

// ---------- GET payout history + balance ----------
export async function GET() {
  try {
    const user = await requireUser();
    // [B-8] host-only endpoint (admins keep read passthrough)
    if (!isHostRole(user.role) && user.role !== "ADMIN")
      return fail("Host account required", 403);
    const [payouts, completedAgg, sums] = await Promise.all([
      db.payout.findMany({
        where: { hostId: user.id },
        orderBy: { createdAt: "desc" },
        take: 200, // [B10][D1-9] bound the history LIST only
      }),
      db.booking.aggregate({
        where: { hostId: user.id, status: "COMPLETED" },
        _sum: { totalCents: true },
      }),
      // Round-4 audit [A-F2][B-F5]: exact ledger aggregates — the old filter
      // over a take:200 slice dropped the oldest (PAID) rows and silently
      // overstated the balance for prolific hosts.
      payoutSums(db, user.id),
    ]);
    // [T2] integer cents: single rounding at the 88% share boundary, exact
    // int subtraction, clamp AFTER the subtraction (as before); the wire
    // value is converted to dollars once at the response boundary.
    const grossCents = hostShareCents(completedAgg._sum.totalCents ?? 0);
    const balanceCents = Math.max(grossCents - sums.paidCents - sums.pendingCents, 0);
    return ok({
      payouts: payouts.map((p) => ({
        id: p.id,
        amount: centsToDollars(p.amountCents),
        method: p.method,
        status: p.status,
        note: p.note,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
        // [A2-M4/R63] masked destination snapshot, null = none captured
        destinationLabel: p.destinationLabel ?? null,
      })),
      balance: centsToDollars(balanceCents),
      // [A2-M4/R63] remembered destination defaults (User columns, masked)
      payoutDefaults: {
        method: user.payoutMethod ?? null,
        destinationLabel: user.payoutDestination ?? null,
      },
    });
  } catch (e) {
    return handleError(e);
  }
}

// ---------- POST request a payout ----------
// [B9][D1-2] money input hygiene — payout input stays DOLLARS on the wire;
// [T2] isDollars2dp replaces float-division-based multipleOf(0.01) (which
// false-rejects e.g. 4.35) and the stored value is integer cents.
const postSchema = z.object({
  amount: z
    .number()
    .min(10, "Amount must be at least $10")
    .max(100000, "Amount cannot exceed $100000")
    .refine(isDollars2dp, "Amount supports at most 2 decimal places"),
  // [B-5/R51] payout destination onboarding: the host picks the method at
  // request time instead of every row silently carrying the schema default.
  // Enum = the UPPER_SNAKE codes this ledger already echoes (admin PATCH uses
  // the same format contract). Omitted → undefined → column default
  // BANK_TRANSFER, so existing clients stay backward-compatible.
  method: z.enum(["BANK_TRANSFER", "PAYPAL"]).optional(),
  // [A2-M4/R63] payout destination: bank account number / PayPal email /
  // similar handle — validated loose (charset only) because formats vary by
  // method; the RAW string is never persisted, only maskDestination's label.
  // Omitted → undefined → nothing extra happens (backward-compatible).
  destination: z
    .string()
    .trim()
    .min(6, "Destination must be at least 6 characters")
    .max(60)
    .regex(/^[A-Za-z0-9@.\-+ ]+$/, "Destination contains invalid characters")
    .optional(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    // [B-8] host-only endpoint (admins keep passthrough)
    if (!isHostRole(user.role) && user.role !== "ADMIN")
      return fail("Host account required", 403);

    // [C-11] cap payout-request spam: 5 requests per user per minute
    const rl = rateLimit(`payout:${user.id}`, 5, 60_000);
    if (!rl.allowed)
      return fail(`Too many payout requests. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const input = postSchema.parse(await req.json());
    const amountCents = dollarsToCents(input.amount);
    // [A2-M4/R63] snapshot the masked destination onto the payout row — the
    // raw account number/email is never persisted anywhere.
    const destinationLabel = input.destination
      ? maskDestination(input.destination)
      : null;

    // balance check + payout creation in one transaction (prevents concurrent over-requesting)
    const payout = await db.$transaction(async (tx) => {
      // [C-11] write-lock-first: SQLite allows a single writer, so grab the write
      // lock immediately with a harmless no-op write (rewriting the same value).
      // This is the BEGIN IMMEDIATE pattern: concurrent payout requests serialize
      // here, so the balance reads below always observe previously committed
      // payouts instead of two requests reading the same balance and over-drawing.
      await tx.user.update({
        where: { id: user.id },
        data: { responseRate: user.responseRate },
      });

      const [completedAgg, sums] = await Promise.all([
        // [B10] aggregate keeps the balance math exact without loading rows
        tx.booking.aggregate({
          where: { hostId: user.id, status: "COMPLETED" },
          _sum: { totalCents: true },
        }),
        payoutSums(tx, user.id), // [A-F2] exact ledger sums, see GET
      ]);
      const grossCents = hostShareCents(completedAgg._sum.totalCents ?? 0);
      const balanceCents = grossCents - sums.paidCents - sums.pendingCents;
      // [R5-A-6] clamp before the check: a legacy overpaid host (paid > gross)
      // must see "$0.00", not a negative allowance
      const clampedCents = Math.max(balanceCents, 0);

      // [T2] exact integer comparison — no float representation drift
      if (amountCents > clampedCents)
        throw new PayoutError(`You can request up to $${centsToDollars(clampedCents).toFixed(2)}`, 409);

      return tx.payout.create({
        data: {
          hostId: user.id,
          amountCents,
          method: input.method,
          status: "PENDING", // [B-5/R51] undefined method → column default BANK_TRANSFER
          destinationLabel, // [A2-M4/R63] masked snapshot (null when omitted)
        },
      });
    });

    // [A2-M4/R63] remember the destination as the user's default for the
    // NEXT request (masked — the same display-safe label as the row
    // snapshot; omitted method keeps the BANK_TRANSFER default). Runs AFTER
    // the payout create, best-effort + isolated (the moderation.ts
    // host-summary notice pattern): a defaults-write hiccup must never
    // regress the committed payout into a 500 — the client would toast an
    // error while the row exists, and the retry would hit the balance guard.
    if (input.destination) {
      try {
        await db.user.update({
          where: { id: user.id },
          data: {
            payoutMethod: input.method ?? "BANK_TRANSFER",
            payoutDestination: destinationLabel,
          },
        });
      } catch (err) {
        console.error("[host/payouts] destination-defaults write failed", err);
      }
    }

    await db.notification.create({
      data: {
        userId: user.id,
        type: "PAYOUT",
        title: "Payout requested",
        body: `Your payout request of $${centsToDollars(amountCents).toFixed(2)} is being processed.`,
        link: "/host", // [A4-8]
      },
    });

    return ok({ id: payout.id, status: payout.status, method: payout.method }, 201); // [B-5/R51] echo the chosen destination (additive)
  } catch (e) {
    if (e instanceof PayoutError) return fail(e.message, e.status);
    return handleError(e);
  }
}
