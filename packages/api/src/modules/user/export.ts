/**
 * "Download my data" (PDPL right of access): the caller's OWN data only, as
 * one JSON document. Other people's data never appears: messages, posts and
 * comments are the ones the caller wrote; bookings (as guest or as host) carry
 * no contact details of the other side.
 */
import { desc, eq } from "@workspace/db";
import {
  booking,
  community,
  communityPost,
  experience,
  favorite,
  hostProfile,
  message,
  postComment,
  review,
  user,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";

/** Bump when the shape changes. */
export const EXPORT_VERSION = 2;

/** Bookings on the caller's listings: what happened, never the guest's contact details. */
const hostedBookings = (userId: string) =>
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
      subtotalHalalas: booking.subtotalHalalas,
      refundedHalalas: booking.refundedHalalas,
      currency: booking.currency,
      createdAt: booking.createdAt,
      cancelledAt: booking.cancelledAt,
    })
    .from(booking)
    .where(eq(booking.hostId, userId))
    .orderBy(desc(booking.createdAt));

const communityPosts = (userId: string) =>
  db
    .select({
      community: community.nameEn,
      body: communityPost.body,
      createdAt: communityPost.createdAt,
    })
    .from(communityPost)
    .innerJoin(community, eq(community.id, communityPost.communityId))
    .where(eq(communityPost.authorId, userId))
    .orderBy(desc(communityPost.createdAt));

const communityComments = (userId: string) =>
  db
    .select({
      postId: postComment.postId,
      body: postComment.body,
      createdAt: postComment.createdAt,
    })
    .from(postComment)
    .where(eq(postComment.authorId, userId))
    .orderBy(desc(postComment.createdAt));

export const exportUserData = async (userId: string, now = new Date()) => {
  const [
    profile,
    host,
    bookings,
    reviews,
    messages,
    wishlist,
    hosted,
    posts,
    comments,
  ] = await Promise.all([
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
    hostedBookings(userId),
    communityPosts(userId),
    communityComments(userId),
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
    hostedBookings: hosted,
    communityPosts: posts,
    communityComments: comments,
  };
};
