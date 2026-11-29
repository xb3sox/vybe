import { randomBytes } from "node:crypto";

import { community, communityMembership } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { HttpStatusCode } from "@workspace/shared/constants";

import { fail } from "./sql";

import type { CreateCommunityInput } from "./schema";

const slugify = (name: string) =>
  name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 60);

const MAX_ATTEMPTS = 5;

/** Static segments of `/api/communities/*`: a slug equal to one would be shadowed by its route. */
const RESERVED_SLUGS = new Set(["facets", "posts", "comments"]);

/**
 * Creating a community is for hosts and admins (the router checks the role): the
 * old app let any signed-in user create one and had no approval step, and this
 * schema has no pending state, so the roles that are already vetted do it.
 * The creator becomes the first member and the owner (moderator).
 */
export const createCommunity = (userId: string, input: CreateCommunityInput) =>
  db.transaction(async (tx) => {
    const base = slugify(input.nameEn) || "community";

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const slug =
        attempt === 0 && !RESERVED_SLUGS.has(base)
          ? base
          : `${base}-${randomBytes(2).toString("hex")}`;
      const [row] = await tx
        .insert(community)
        .values({
          slug,
          nameAr: input.nameAr,
          nameEn: input.nameEn,
          descriptionAr: input.descriptionAr,
          descriptionEn: input.descriptionEn,
          icon: input.icon,
          city: input.city ?? null,
          tags: input.tags,
          memberCount: 1,
          createdById: userId,
        })
        .onConflictDoNothing({ target: community.slug })
        .returning({ id: community.id, slug: community.slug });

      if (!row) continue;

      await tx
        .insert(communityMembership)
        .values({ communityId: row.id, userId });

      return row;
    }

    throw fail(HttpStatusCode.CONFLICT, "communities:error.nameTaken");
  });
