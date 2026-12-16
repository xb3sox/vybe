import * as z from "zod";

import { plainText } from "../../lib/plain-text";

import type { ExperienceCardDto } from "../experiences/schema";

export const PROFILE_NAME_MIN = 2;
export const PROFILE_NAME_MAX = 60;
export const PROFILE_BIO_MAX = 300;
export const PROFILE_LISTINGS_LIMIT = 12;
export const PROFILE_REVIEWS_PAGE_SIZE = 6;

export const profileIdParamSchema = z.object({
  id: z.string().min(1).max(64),
});

export const profileQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  locale: z.enum(["ar", "en"]).optional(),
});

export const updateProfileSchema = z
  .object({
    name: plainText(PROFILE_NAME_MIN, PROFILE_NAME_MAX),
    bio: plainText(0, PROFILE_BIO_MAX),
  })
  .partial()
  .refine((value) => value.name !== undefined || value.bio !== undefined);

/** Review received by a host, shown on their public profile. First names only. */
export interface ProfileReviewDto {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  author: { name: string; image: string | null };
  experience: { slug: string; title: string };
  hostReply: string | null;
}

/**
 * Everything a stranger may see. Built from an explicit column list: no email,
 * phone, city, role other than the host flag, or account state.
 */
export interface PublicProfileDto {
  id: string;
  name: string;
  image: string | null;
  bio: string | null;
  memberSince: string;
  isHost: boolean;
  /** Public trust mark (#121): an admin checked the host's ID and called them. */
  isVerified: boolean;
  rating: { average: number; count: number };
  listings: ExperienceCardDto[];
  listingCount: number;
  reviews: {
    items: ProfileReviewDto[];
    page: number;
    pageSize: number;
    total: number;
  };
}

/** The signed-in user's own editable profile. */
export interface OwnProfileDto {
  id: string;
  name: string;
  image: string | null;
  bio: string | null;
}
