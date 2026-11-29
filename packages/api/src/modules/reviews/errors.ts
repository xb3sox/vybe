import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

/** Translated review errors: every key exists in `reviews.json` (ar + en) under `error.*`. */
const ReviewErrorKey = {
  notFound: HttpStatusCode.NOT_FOUND,
  notCompleted: HttpStatusCode.CONFLICT,
  windowClosed: HttpStatusCode.CONFLICT,
  alreadyReviewed: HttpStatusCode.CONFLICT,
  editWindowClosed: HttpStatusCode.CONFLICT,
  hidden: HttpStatusCode.CONFLICT,
  alreadyReplied: HttpStatusCode.CONFLICT,
} as const;
type ReviewErrorKey = keyof typeof ReviewErrorKey;

export const reviewError = (key: ReviewErrorKey) =>
  new HttpException(ReviewErrorKey[key], {
    code: key === "notFound" ? "error.notFound" : `reviews:error.${key}`,
  });
