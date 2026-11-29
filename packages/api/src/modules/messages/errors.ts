import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

/** Translated errors — every key exists in `messages.json` (ar + en) under `error.*`. */
export const MessageErrorKey = {
  /** Unknown id OR not yours: the same answer, so ids cannot be probed. */
  notFound: HttpStatusCode.NOT_FOUND,
  /** Blocked either way, or the other account is gone: one answer, nobody learns which. */
  unavailable: HttpStatusCode.FORBIDDEN,
  /** A host may only write to guests who booked with them. */
  notAllowed: HttpStatusCode.FORBIDDEN,
  ownListing: HttpStatusCode.UNPROCESSABLE_ENTITY,
  cannotBlockSelf: HttpStatusCode.UNPROCESSABLE_ENTITY,
  ownMessage: HttpStatusCode.UNPROCESSABLE_ENTITY,
  rateLimited: HttpStatusCode.TOO_MANY_REQUESTS,
  reportLimit: HttpStatusCode.TOO_MANY_REQUESTS,
  reportDuplicate: HttpStatusCode.CONFLICT,
  clientIdReused: HttpStatusCode.CONFLICT,
} as const;
export type MessageErrorKey = keyof typeof MessageErrorKey;

export const messageError = (key: MessageErrorKey) =>
  new HttpException(MessageErrorKey[key], { code: `messages:error.${key}` });
