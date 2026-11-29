import { and, inArray, or, sql } from "@workspace/db";
import { experience } from "@workspace/db/schema";

import { CITY_NAMES, normalizeSearchText } from "./cities";

import type { SQL } from "@workspace/db";

/*
 * Text search over listings, Arabic and English.
 * The SQL helpers and their indexes live in migration 0018_discover_search.
 */

const MAX_TERMS = 8;

const searchVector = sql`vybe_experience_search_tsv(${experience.titleAr}, ${experience.titleEn}, ${experience.taglineAr}, ${experience.taglineEn}, ${experience.descriptionAr}, ${experience.descriptionEn}, ${experience.city}, ${experience.district})`;

const searchText = sql`vybe_experience_search_text(${experience.titleAr}, ${experience.titleEn}, ${experience.city}, ${experience.district})`;

const stripArticle = (value: string) => value.replace(/^ال/, "");

const CITY_PHRASES = Object.entries(CITY_NAMES)
  .flatMap(([key, names]) =>
    [names.ar, names.en, ...(names.aliases ?? [])].map((name) => ({
      key,
      words: normalizeSearchText(name)
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean)
        .map(stripArticle),
    })),
  )
  /* Longest phrase first, so "abu dhabi" wins over a one-word name. */
  .sort((a, b) => b.words.length - a.words.length);

/** Splits a query into search terms and the cities it names ("رحلة رياض"). */
export const parseSearchQuery = (query: string) => {
  const terms = normalizeSearchText(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, MAX_TERMS);
  const bare = terms.map(stripArticle);
  const used = new Set<number>();
  const cities = new Set<string>();

  for (const phrase of CITY_PHRASES) {
    for (let start = 0; start + phrase.words.length <= bare.length; start++) {
      const isMatch = phrase.words.every(
        (word, offset) =>
          bare[start + offset] === word && !used.has(start + offset),
      );
      if (!isMatch) continue;

      cities.add(phrase.key);
      phrase.words.forEach((_, offset) => used.add(start + offset));
    }
  }

  return {
    terms,
    cities: [...cities],
    /** Terms left once the city words are taken out. */
    rest: terms.filter((_, index) => !used.has(index)),
  };
};

/**
 * Every term must match, each as a prefix ("diri" finds "Diriyah"). A single
 * letter is matched whole: as a prefix it would match half the catalogue.
 */
const prefixQuery = (terms: string[]) =>
  sql`to_tsquery('simple', vybe_search_normalize(${terms.map((term) => (term.length > 1 ? `${term}:*` : term)).join(" & ")}))`;

const HAS_LATIN = /[a-z]/i;

const textMatch = (terms: string[], raw: string): SQL => {
  const phrase = terms.join(" ");
  const matches: SQL[] = [
    sql`${searchVector} @@ ${prefixQuery(terms)}`,
    /* Typo tolerance on titles and places ("diriya", "جده"). */
    sql`${phrase} <% ${searchText}`,
  ];

  if (HAS_LATIN.test(raw)) {
    const latin = terms.filter((term) => HAS_LATIN.test(term));
    const other = terms.filter((term) => !HAS_LATIN.test(term));

    /*
     * English stemming: "hikes" finds "hike". In a mixed query
     * ("pottery عائلات") the Arabic terms must still match.
     */
    matches.push(
      and(
        sql`${searchVector} @@ plainto_tsquery('english', ${latin.join(" ")})`,
        other.length > 0
          ? sql`${searchVector} @@ ${prefixQuery(other)}`
          : undefined,
      ) ?? sql`false`,
    );
  }

  return or(...matches) ?? sql`false`;
};

export interface SearchClause {
  readonly where: SQL;
  /** Higher is a better match. */
  readonly rank: SQL<number>;
}

/** `null` when the query holds nothing searchable (empty, punctuation only). */
export const buildSearchClause = (query: string): SearchClause | null => {
  const { terms, cities, rest } = parseSearchQuery(query);
  if (terms.length === 0) return null;

  const full = textMatch(terms, query);
  const phrase = terms.join(" ");
  const rank = sql<number>`(ts_rank(${searchVector}, ${prefixQuery(terms)}) + word_similarity(${phrase}, ${searchText}))`;

  if (cities.length === 0) return { where: full, rank };

  /* "pottery jeddah" also means: pottery, in Jeddah. */
  const inCity = and(
    inArray(experience.city, cities),
    rest.length > 0 ? textMatch(rest, rest.join(" ")) : undefined,
  );

  return { where: or(full, inCity) ?? full, rank };
};
