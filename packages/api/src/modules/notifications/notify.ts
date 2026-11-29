import { notification } from "@workspace/db/schema";

import type { db } from "@workspace/db/server";
import type { NotificationType } from "@workspace/shared/constants";

/** A transaction on the database. */
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface NotifyInput {
  userId: string;
  type: NotificationType;
  /**
   * Facts only, never rendered text: the client renders `type` + `data.event` per language
   * (e.g. `{ bookingId, code, titleAr, titleEn }`, `{ event: "payout.paid", amountHalalas }`).
   */
  data: Record<string, unknown>;
  /** In-app path to open, e.g. `/trips/abc`. Must start with a single `/`. */
  link?: string | null;
}

/**
 * Writes one in-app notification INSIDE the caller's transaction, so it exists
 * if and only if the thing it announces was committed.
 */
export const notify = async (tx: Tx, input: NotifyInput) => {
  const link = input.link ?? null;

  if (link !== null && !/^\/(?!\/)/.test(link)) {
    throw new Error("notify: link must be an in-app path");
  }

  await tx.insert(notification).values({
    userId: input.userId,
    type: input.type,
    data: input.data,
    link,
  });
};
