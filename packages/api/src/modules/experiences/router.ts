import { Hono } from "hono";

import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import { validate } from "../../middleware";
import {
  getExperienceBySlug,
  getPublicExperienceId,
  getReviews,
  getSimilarExperiences,
  getSlots,
} from "./detail";
import { getFacets, listExperiences } from "./queries";
import {
  listExperiencesQuerySchema,
  localeQuerySchema,
  reviewsQuerySchema,
  slotsQuerySchema,
  slugParamSchema,
} from "./schema";

import type { Context } from "hono";

/*
 * Never shared-cached: a response depends on moderation state (a suspended
 * listing or a hidden review must vanish at once) and on the negotiated
 * language (cookie / Accept-Language), which a shared cache would not vary on.
 */
const NO_STORE = "no-store";

const localeOf = (c: Context, requested?: string) => {
  const fromRequest: unknown = c.get("locale");

  return requested ?? (typeof fromRequest === "string" ? fromRequest : "ar");
};

const notFound = () =>
  new HttpException(HttpStatusCode.NOT_FOUND, { code: "error.notFound" });

/**
 * experiences API — mounted at `/api/experiences`. Public and read-only:
 * every route returns approved listings only, through PII-free serializers.
 */
export const experiencesRouter = new Hono()
  .get("/", validate("query", listExperiencesQuerySchema), async (c) => {
    const { locale, ...input } = c.req.valid("query");

    c.header("Cache-Control", NO_STORE);
    return c.json(await listExperiences(input, localeOf(c, locale)));
  })
  .get("/facets", validate("query", localeQuerySchema), async (c) => {
    c.header("Cache-Control", NO_STORE);
    return c.json(await getFacets(localeOf(c, c.req.valid("query").locale)));
  })
  .get(
    "/:slug",
    validate("param", slugParamSchema),
    validate("query", localeQuerySchema),
    async (c) => {
      const experience = await getExperienceBySlug(
        c.req.valid("param").slug,
        localeOf(c, c.req.valid("query").locale),
      );

      if (!experience) throw notFound();

      c.header("Cache-Control", NO_STORE);
      return c.json(experience);
    },
  )
  .get(
    "/:slug/slots",
    validate("param", slugParamSchema),
    validate("query", slotsQuerySchema),
    async (c) => {
      const id = await getPublicExperienceId(c.req.valid("param").slug);
      if (!id) throw notFound();

      c.header("Cache-Control", NO_STORE);
      return c.json({ slots: await getSlots(id, c.req.valid("query").slot) });
    },
  )
  .get(
    "/:slug/reviews",
    validate("param", slugParamSchema),
    validate("query", reviewsQuerySchema),
    async (c) => {
      const id = await getPublicExperienceId(c.req.valid("param").slug);
      if (!id) throw notFound();

      c.header("Cache-Control", NO_STORE);
      return c.json(await getReviews(id, c.req.valid("query")));
    },
  )
  .get(
    "/:slug/similar",
    validate("param", slugParamSchema),
    validate("query", localeQuerySchema),
    async (c) => {
      const { slug } = c.req.valid("param");
      const id = await getPublicExperienceId(slug);
      if (!id) throw notFound();

      c.header("Cache-Control", NO_STORE);
      return c.json({
        items: await getSimilarExperiences(
          slug,
          localeOf(c, c.req.valid("query").locale),
        ),
      });
    },
  );
