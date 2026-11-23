import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  ok,
  fail,
  handleError,
  centsToDollars,
  rateLimit,
  PayoutError, // [B17][A1-9] hoisted into lib/api-helpers
} from "@/lib/api-helpers";
import { requireRole } from "@/lib/auth";
import { hostShareCents } from "@/lib/constants";
import { payoutSums } from "@/lib/payouts";

// ---------- PATCH /api/admin/payouts/:id (mark paid / reject) ----------
const schema = z.object({
  action: z.enum(["pay", "reject"]),
  note: z.string().max(200).optional(),
  // [R5-B-8] constrained to the ledger's format contract (UPPER_SNAKE method
  // codes echoed verbatim on host dashboards) instead of any free-form string
  method: z.string().regex(/^[A-Z][A-Z_]{1,39}$/).optional(),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireRole("ADMIN");
    // [R5-D-4] shared admin-op budget (mirrors admin/users)
    const rl = rateLimit(`admin-op:${admin.id}`, 60, 60_000);
    if (!rl.allowed)
      return fail(`Too many admin operations. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });
    const { id } = await params;
    const { action, note, method } = schema.parse(await req.json());

    const payout = await db.payout.findUnique({ where: { id } });
    if (!payout) return fail("Payout not found", 404);

    if (action === "pay") {
      // [A2-2] paying must not overdraw the host's earned balance: mirror the
      // host/payouts formula exactly (0.88 × Σ COMPLETED booking totals, minus
      // Σ PAID payouts, minus Σ other PENDING payouts), computed inside one
      // transaction guarded by a no-op write lock (BEGIN IMMEDIATE pattern,
      // same as host/payouts POST) so concurrent balance reads serialize.
      try {
        await db.$transaction(async (tx) => {
          const host = await tx.user.findUnique({
            where: { id: payout.hostId },
            select: { responseRate: true },
          });
          if (!host) throw new PayoutError("Host not found", 404);
          await tx.user.update({
            where: { id: payout.hostId },
            data: { responseRate: host.responseRate }, // no-op write = grab the write lock
          });

          // [B10] aggregate keeps the balance math exact without loading every
          // COMPLETED booking row: same formula as host/payouts [A2-2].
          // Round-4 audit [A-F2][B-F5]: ledger sums are exact aggregates now
          // (the take:200 slice dropped the oldest PAID rows).
          const [completedAgg, sums] = await Promise.all([
            tx.booking.aggregate({
              where: { hostId: payout.hostId, status: "COMPLETED" },
              _sum: { totalCents: true },
            }),
            payoutSums(tx, payout.hostId),
          ]);
          // [T2] integer cents: one rounding at the share boundary, exact int
          // subtraction below; the "other" PENDING payouts exclude the one
          // being paid right now.
          const grossCents = hostShareCents(completedAgg._sum.totalCents ?? 0);
          const pendingCents = Math.max(
            sums.pendingCents - (payout.status === "PENDING" ? payout.amountCents : 0),
            0
          );
          const balanceCents = grossCents - sums.paidCents - pendingCents;

          // exact integer comparison: no float representation drift [T2]
          if (payout.amountCents > balanceCents)
            throw new PayoutError("Insufficient host balance for this payout", 409);

          // [A-48/B-6] winner-takes-all conditional update: only the request that
          // actually transitions PENDING → PAID succeeds.
          const res = await tx.payout.updateMany({
            where: { id, status: "PENDING" },
            data: {
              status: "PAID",
              note: note || null,
              method, // undefined = leave the stored method untouched
            },
          });
          if (res.count === 0) throw new PayoutError("Payout already processed", 409);
        });
      } catch (err) {
        if (err instanceof PayoutError) return fail(err.message, err.status);
        throw err;
      }
    } else {
      // reject: winner-takes-all conditional update as before
      const res = await db.payout.updateMany({
        where: { id, status: "PENDING" },
        data: {
          status: "REJECTED",
          note: note || null,
          method,
        },
      });
      if (res.count === 0) return fail("Payout already processed", 409);
    }

    // [W1/R51-review] B-5 made the host choose the destination, so the paid
    // notification must name it honestly — "bank account" is a falsehood for
    // a PayPal payout on a money surface. Admin override wins, else stored.
    const effectiveMethod = method ?? payout.method;
    const destination = effectiveMethod === "PAYPAL" ? "PayPal account" : "bank account";
    await db.notification.create({
      data: {
        userId: payout.hostId,
        type: "PAYOUT",
        title: action === "pay" ? "Payout sent" : "Payout request rejected",
        body: `$${centsToDollars(payout.amountCents).toFixed(2)}: ${action === "pay" ? `has been transferred to your ${destination}.` : note || "Contact support for details."}`,
        link: "/host", // [A4-8]
      },
    });

    return ok({ done: true });
  } catch (e) {
    return handleError(e);
  }
}
