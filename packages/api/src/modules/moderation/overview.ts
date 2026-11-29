import { and, count, eq, gte, inArray, sql } from "@workspace/db";
import {
  booking,
  experience,
  payout,
  report,
  user,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  BookingStatus,
  ExperienceStatus,
  PayoutStatus,
  ReportStatus,
} from "@workspace/shared/constants";

const DAY_MS = 86_400_000;

/** Bookings that were paid for (confirmed or completed) count towards GMV. */
const PAID_STATUSES = [BookingStatus.CONFIRMED, BookingStatus.COMPLETED];

const windowStats = async (since: Date) => {
  const [users, bookings] = await Promise.all([
    db.select({ value: count() }).from(user).where(gte(user.createdAt, since)),
    db
      .select({
        count: count(),
        gmvHalalas: sql<string>`coalesce(sum(${booking.totalHalalas}), 0)::bigint`,
      })
      .from(booking)
      .where(
        and(
          gte(booking.createdAt, since),
          inArray(booking.status, PAID_STATUSES),
        ),
      ),
  ]);

  return {
    newUsers: users[0]?.value ?? 0,
    bookings: bookings[0]?.count ?? 0,
    gmvHalalas: Number(bookings[0]?.gmvHalalas ?? 0),
  };
};

/** Key numbers for `/admin`. Every figure is a live query. */
export const getOverview = async () => {
  const now = Date.now();

  const [pendingListings, openReports, pendingPayouts, last7, last30] =
    await Promise.all([
      db
        .select({ value: count() })
        .from(experience)
        .where(eq(experience.status, ExperienceStatus.PENDING)),
      db
        .select({ value: count() })
        .from(report)
        .where(eq(report.status, ReportStatus.OPEN)),
      db
        .select({
          value: count(),
          amountHalalas: sql<string>`coalesce(sum(${payout.amountHalalas}), 0)::bigint`,
        })
        .from(payout)
        .where(eq(payout.status, PayoutStatus.PENDING)),
      windowStats(new Date(now - 7 * DAY_MS)),
      windowStats(new Date(now - 30 * DAY_MS)),
    ]);

  return {
    pendingListings: pendingListings[0]?.value ?? 0,
    openReports: openReports[0]?.value ?? 0,
    pendingPayouts: pendingPayouts[0]?.value ?? 0,
    pendingPayoutsHalalas: Number(pendingPayouts[0]?.amountHalalas ?? 0),
    last7,
    last30,
  };
};
