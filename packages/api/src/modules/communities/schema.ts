import * as z from "zod";

import { plainText } from "../../lib/plain-text";

import type { ExperienceCardDto } from "../experiences/schema";

/* ───────────── limits ───────────── */

export const POST_MIN = 2;
export const POST_MAX = 1000;
export const COMMENT_MAX = 500;
export const MAX_PINNED = 3;
export const POSTS_PAGE_SIZE = 10;
export const COMMENTS_PAGE_SIZE = 20;
export const MEMBERS_PAGE_SIZE = 24;
export const COMMUNITIES_PAGE_SIZE = 12;
/** Writes allowed per user per minute (counted in the database, so every server obeys it). */
export const POSTS_PER_MINUTE = 5;
export const COMMENTS_PER_MINUTE = 10;

export const CommunitySort = {
  MEMBERS: "members",
  ACTIVITY: "activity",
} as const;
export type CommunitySort = (typeof CommunitySort)[keyof typeof CommunitySort];

/* ───────────── request schemas ───────────── */

const id = z.string().min(1).max(64);
const locale = z.enum(["ar", "en"]).optional();

export const slugParamSchema = z.object({
  slug: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9-]+$/),
});
export const postParamSchema = z.object({ postId: id });
export const commentParamSchema = z.object({ commentId: id });
export const memberParamSchema = slugParamSchema.extend({ userId: id });

export const listCommunitiesQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  city: z.string().trim().max(40).optional(),
  tag: z.string().trim().max(40).optional(),
  sort: z.enum(Object.values(CommunitySort) as [CommunitySort]).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(48)
    .default(COMMUNITIES_PAGE_SIZE),
  locale,
});
export type ListCommunitiesInput = z.infer<typeof listCommunitiesQuerySchema>;

export const localeQuerySchema = z.object({ locale });

const CURSOR_SHAPE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.\d{6}Z~[A-Za-z0-9_-]{1,64}$/;

/**
 * `<microsecond ISO time>~<id>`, exactly as the server writes it: the shape, a real calendar
 * date and a real clock time. Shared with the web page, which falls back to page one.
 */
export const isValidCursor = (value: string) => {
  const match = CURSOR_SHAPE.exec(value);
  if (!match) return false;

  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined ||
    second === undefined
  ) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    hour < 24 &&
    minute < 60 &&
    second < 60
  );
};

const cursor = z.string().max(120).refine(isValidCursor).optional();

export const detailQuerySchema = z.object({ locale, cursor });
export const postsQuerySchema = z.object({ cursor });
export const commentsQuerySchema = z.object({ cursor });
export const membersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(500).default(1),
});

export const createPostSchema = z.object({
  body: plainText(POST_MIN, POST_MAX),
  experienceId: id.optional(),
});
export const editPostSchema = z.object({ body: plainText(POST_MIN, POST_MAX) });
export const createCommentSchema = z.object({
  body: plainText(1, COMMENT_MAX),
});

export const createCommunitySchema = z.object({
  nameAr: plainText(3, 60),
  nameEn: plainText(3, 60),
  descriptionAr: plainText(20, 600),
  descriptionEn: plainText(20, 600),
  icon: z.string().trim().min(1).max(8).default("✨"),
  city: z.string().trim().min(2).max(40).optional(),
  tags: z
    .array(z.string().trim().toLowerCase().min(2).max(30))
    .max(6)
    .default([]),
});
export type CreateCommunityInput = z.infer<typeof createCommunitySchema>;

/* ───────────── responses (no personal data) ───────────── */

export interface AuthorDto {
  id: string;
  /** Empty when the person has no public name: show the translated "Vybe guest". */
  name: string;
  image: string | null;
}

export interface CommunityCardDto {
  id: string;
  slug: string;
  name: string;
  description: string;
  icon: string;
  city: string | null;
  cityLabel: string | null;
  tags: string[];
  memberCount: number;
  postCount: number;
  lastActivityAt: string | null;
}

export interface CommunityListDto {
  items: CommunityCardDto[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface CommunityFacetsDto {
  cities: { city: string; label: string; count: number }[];
  tags: { tag: string; count: number }[];
  total: number;
}

export interface PostDto {
  id: string;
  communityId: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  pinned: boolean;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  isMine: boolean;
  author: AuthorDto;
  experience: ExperienceCardDto | null;
}

export interface PostPageDto {
  items: PostDto[];
  nextCursor: string | null;
}

export interface CommentDto {
  id: string;
  postId: string;
  body: string;
  createdAt: string;
  isMine: boolean;
  /** The author, or the owner of the community. */
  canRemove: boolean;
  author: AuthorDto;
}

export interface CommentPageDto {
  items: CommentDto[];
  nextCursor: string | null;
}

export interface ViewerDto {
  signedIn: boolean;
  isMember: boolean;
  isOwner: boolean;
}

export interface CommunityDetailDto {
  community: CommunityCardDto & {
    nameAr: string;
    nameEn: string;
    descriptionAr: string;
    descriptionEn: string;
    createdAt: string;
  };
  viewer: ViewerDto;
  linkedExperiences: ExperienceCardDto[];
  pinned: PostDto[];
  posts: PostPageDto;
}

export interface MemberDto {
  id: string;
  name: string;
  image: string | null;
  joinedAt: string;
  isOwner: boolean;
}

export interface MemberPageDto {
  items: MemberDto[];
  page: number;
  total: number;
  totalPages: number;
}
