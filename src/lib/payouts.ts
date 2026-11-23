import "server-only";
import { db } from "@/lib/db";

// Round-4 audit [A-F2][B-F5]: payout balances were computed by filtering a
// take:200 findMany slice — hosts with more than 200 payouts silently lost the
// oldest (necessarily PAID) rows from the sum, overstating the balance and
// enabling a real over-payment validated by the same truncated math on both
// the request and admin-pay paths. Both sums are now exact GROUP BY aggregates
// over the full ledger; the take:200 findMany stays only for the history LIST.
// [T2] money is integer cents — the sums are pure int adds, no rounding needed.

type PayoutClient = typeof db | Parameters<Parameters<typeof db.$transaction>[0]>[0];

// [A2-M4/R63] display-safe destination mask. The FULL account number is
// never persisted anywhere — only this masked label is stored (Payout
// snapshot + User default) and displayed (host history + admin rows).
// Email destinations keep their domain (readable enough to recognize,
// masked enough to not leak the handle); account-style inputs keep last 4.
// [R63-RV-N6] a 1-char email local part would be fully revealed by the
// first-char keep ("a@b.com" → "a••••@b.com" still shows the whole local) —
// anything that short collapses to the pure mask instead.
export function maskDestination(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  const at = s.indexOf("@");
  if (at > 0) {
    if (at === 1) return `••••${s.slice(at)}`;
    return `${s.slice(0, 1)}••••${s.slice(at)}`;
  }
  const tail = s.slice(-4);
  return `•••• ${tail}`;
}

export async function payoutSums(
  client: PayoutClient,
  hostId: string
): Promise<{ paidCents: number; pendingCents: number }> {
  const [paidAgg, pendingAgg] = await Promise.all([
    client.payout.aggregate({
      where: { hostId, status: "PAID" },
      _sum: { amountCents: true },
    }),
    client.payout.aggregate({
      where: { hostId, status: "PENDING" },
      _sum: { amountCents: true },
    }),
  ]);
  return {
    paidCents: paidAgg._sum.amountCents ?? 0,
    pendingCents: pendingAgg._sum.amountCents ?? 0,
  };
}
