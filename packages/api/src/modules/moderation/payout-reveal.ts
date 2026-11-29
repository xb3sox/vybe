import { db } from "@workspace/db/server";
import { PayoutStatus } from "@workspace/shared/constants";

import { revealPayoutDestination } from "../payouts/service";
import { conflict, notClaimer, notFound, writeAudit } from "./audit";
import { lockPayout } from "./payouts";

import type { AuditActor } from "./audit";

/**
 * The full IBAN this payout was requested for (frozen at request time), for
 * the operator who CLAIMED it and is about to send the transfer. Audited in
 * the same transaction; the IBAN itself is never written to the audit row or
 * to a log.
 */
export const revealPayout = ({
  id,
  actor,
}: {
  id: string;
  actor: AuditActor;
}) =>
  db.transaction(async (tx) => {
    const { row, claim } = await lockPayout(tx, id);

    if (row.status !== PayoutStatus.PENDING) {
      throw conflict();
    }
    if (claim?.claimedById !== actor.id) {
      throw notClaimer();
    }

    const destination = await revealPayoutDestination(id);
    if (!destination) {
      throw notFound();
    }

    await writeAudit(tx, actor, {
      action: "payout.reveal",
      targetType: "payout",
      targetId: id,
      metadata: { hostId: row.hostId, destinationLabel: row.destinationLabel },
    });

    return { id, ...destination };
  });
