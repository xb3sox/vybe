/** The host's share of a booking, and the balance lock every balance write takes first. */
import { and, eq } from "@workspace/db";
import { hostBalance } from "@workspace/db/schema";
import { divideRounded } from "@workspace/payments/pricing";
import { BPS_DENOMINATOR, HOST_SHARE_BPS } from "@workspace/shared/constants";

import type { db } from "@workspace/db/server";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const HOST_FEE_BPS = BPS_DENOMINATOR - HOST_SHARE_BPS;

/** Pure: what a host earns from one booking, given the money actually held. */
export const hostEarningFor = (input: {
  subtotalHalalas: number;
  serviceFeeHalalas: number;
  heldHalalas: number;
}) => {
  const baseHalalas = Math.max(
    0,
    Math.min(
      input.subtotalHalalas,
      input.heldHalalas - input.serviceFeeHalalas,
    ),
  );
  const feeHalalas = divideRounded(baseHalalas * HOST_FEE_BPS, BPS_DENOMINATOR);

  return { baseHalalas, feeHalalas, amountHalalas: baseHalalas - feeHalalas };
};

/** Locks the host's balance row (creating it first), so balance writes queue up. */
export const lockHostBalance = async (
  tx: Tx,
  hostId: string,
  currency: string,
) => {
  await tx
    .insert(hostBalance)
    .values({ hostId, currency })
    .onConflictDoNothing();
  const [row] = await tx
    .select()
    .from(hostBalance)
    .where(
      and(eq(hostBalance.hostId, hostId), eq(hostBalance.currency, currency)),
    )
    .for("update");
  if (!row) throw new Error("host balance row is missing");
  return row;
};
