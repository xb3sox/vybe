import type {
  AudienceTag,
  ExperienceCategory,
} from "@workspace/shared/constants";

export type SeedHost = "riyadh" | "jeddah";

export interface SeedExperienceCopy {
  title: string;
  tagline: string;
  description: string;
  highlights: string[];
  included: string[];
}

export interface SeedExperience {
  slug: string;
  host: SeedHost;
  city: string;
  district: string;
  /** ISO country code. Defaults to SA. */
  country?: string;
  /** IANA zone. Defaults to Asia/Riyadh. */
  timezone?: string;
  category: ExperienceCategory;
  audience: AudienceTag[];
  priceSar: number;
  durationMinutes: number;
  maxGuests: number;
  /** Local start hour (0-23) in the listing time zone. */
  hour: number;
  featured?: boolean;
  en: SeedExperienceCopy;
  ar: SeedExperienceCopy;
}

export interface SeedCommunity {
  slug: string;
  icon: string;
  city?: string;
  tags: string[];
  en: { name: string; description: string };
  ar: { name: string; description: string };
  posts: { author: string; body: string; experienceSlug?: string }[];
}
