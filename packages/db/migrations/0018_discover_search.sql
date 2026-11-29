-- Discover: Arabic + English listing search (full-text + trigram).
-- Hand-written migration: extension, three IMMUTABLE helpers and two expression
-- indexes on "experience". No table or column changes.
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint

-- Folds case, strips Arabic diacritics and tatweel, and unifies the letter
-- variants people type interchangeably (أ إ آ ٱ → ا, ة → ه, ى → ي, ؤ → و, ئ → ي).
CREATE OR REPLACE FUNCTION vybe_search_normalize(input text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT btrim(
    regexp_replace(
      translate(
        regexp_replace(lower(coalesce(input, '')), '[\u064B-\u065F\u0670\u0640]', '', 'g'),
        U&'\0623\0625\0622\0671\0629\0649\0624\0626\06A9\06CC',
        U&'\0627\0627\0627\0627\0647\064A\0648\064A\0643\064A'
      ),
      '\s+', ' ', 'g'
    )
  )
$$;--> statement-breakpoint

-- Weighted search document: titles (A), tagline + place (B), descriptions (C)
-- on the normalised text, plus English stemming (D) so "hikes" finds "hike".
CREATE OR REPLACE FUNCTION vybe_experience_search_tsv(
  title_ar text, title_en text,
  tagline_ar text, tagline_en text,
  description_ar text, description_en text,
  city text, district text
) RETURNS tsvector
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT
    setweight(to_tsvector('simple'::regconfig, public.vybe_search_normalize(coalesce(title_ar, '') || ' ' || coalesce(title_en, ''))), 'A')
    || setweight(to_tsvector('simple'::regconfig, public.vybe_search_normalize(coalesce(tagline_ar, '') || ' ' || coalesce(tagline_en, '') || ' ' || coalesce(city, '') || ' ' || coalesce(district, ''))), 'B')
    || setweight(to_tsvector('simple'::regconfig, public.vybe_search_normalize(coalesce(description_ar, '') || ' ' || coalesce(description_en, ''))), 'C')
    || setweight(to_tsvector('english'::regconfig, coalesce(title_en, '') || ' ' || coalesce(tagline_en, '') || ' ' || coalesce(description_en, '')), 'D')
$$;--> statement-breakpoint

-- Short text for typo-tolerant trigram matching (titles and place only).
CREATE OR REPLACE FUNCTION vybe_experience_search_text(
  title_ar text, title_en text, city text, district text
) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT public.vybe_search_normalize(coalesce(title_ar, '') || ' ' || coalesce(title_en, '') || ' ' || coalesce(city, '') || ' ' || coalesce(district, ''))
$$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "experience_search_tsv_idx" ON "experience" USING gin (
  vybe_experience_search_tsv("title_ar", "title_en", "tagline_ar", "tagline_en", "description_ar", "description_en", "city", "district")
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "experience_search_trgm_idx" ON "experience" USING gin (
  vybe_experience_search_text("title_ar", "title_en", "city", "district") gin_trgm_ops
);
