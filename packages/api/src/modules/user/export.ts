/**
 * "Download my data" (PDPL right of access): the caller's OWN data only, as
 * one JSON document. Other people's data never appears: messages are the ones
 * the caller sent, bookings carry no guest/host contact details.
 */
import { desc, eq } from "@workspace/db";
import {
  booking,
  experience,
  favorite,
  hostProfile,
  message,
  review,
  user,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";

/** Bump when the shape changes. */
export const EXPORT_VERSION = 1;

export const exportUserData = async (userId: string, now = new Date()) => {
  const [profile, host, bookings, reviews, messages, wishlist] =
    await Promise.all([
      db
        .select({
          id: user.id,
          name: user.name,
          email: user.email,
          emailVerified: user.emailVerified,
          image: user.image,
          bio: user.bio,
          city: user.city,
          locale: user.locale,
          role: user.role,
          accountType: user.accountType,
          twoFactorEnabled: user.twoFactorEnabled,
          createdAt: user.createdAt,
        })
        .from(user)
        .where(eq(user.id, userId))
        .then((rows) => rows[0] ?? null),
      db
        .select({
          displayName: hostProfile.displayName,
          bioAr: hostProfile.bioAr,
          bioEn: hostProfile.bioEn,
          city: hostProfile.city,
          phone: hostProfile.phone,
          createdAt: hostProfile.createdAt,
        })
        .from(hostProfile)
        .where(eq(hostProfile.userId, userId))
        .then((rows) => rows[0] ?? null),
      db
        .select({
          code: booking.code,
          status: booking.status,
          titleAr: booking.titleAr,
          titleEn: booking.titleEn,
          startsAt: booking.startsAt,
          endsAt: booking.endsAt,
          timezone: booking.timezone,
          guests: booking.guests,
          totalHalalas: booking.totalHalalas,
          refundedHalalas: booking.refundedHalalas,
          currency: booking.currency,
          createdAt: booking.createdAt,
          cancelledAt: booking.cancelledAt,
        })
        .from(booking)
        .where(eq(booking.guestId, userId))
        .orderBy(desc(booking.createdAt)),
      db
        .select({
          experience: experience.titleEn,
          rating: review.rating,
          comment: review.comment,
          createdAt: review.createdAt,
        })
        .from(review)
        .innerJoin(experience, eq(experience.id, review.experienceId))
        .where(eq(review.authorId, userId))
        .orderBy(desc(review.createdAt)),
      db
        .select({
          conversationId: message.conversationId,
          body: message.body,
          createdAt: message.createdAt,
        })
        .from(message)
        .where(eq(message.senderId, userId))
        .orderBy(desc(message.createdAt)),
      db
        .select({
          slug: experience.slug,
          titleAr: experience.titleAr,
          titleEn: experience.titleEn,
          savedAt: favorite.createdAt,
        })
        .from(favorite)
        .innerJoin(experience, eq(experience.id, favorite.experienceId))
        .where(eq(favorite.userId, userId))
        .orderBy(desc(favorite.createdAt)),
    ]);

  return {
    version: EXPORT_VERSION,
    exportedAt: now.toISOString(),
    profile,
    hostProfile: host,
    bookings,
    reviews,
    messagesSent: messages,
    wishlist,
  };
};
