import {
  initialize,
  onRequestError as forwardRequestError,
} from "@workspace/monitoring-web/server";

import {
  ConsentChoice,
  parseConsent,
} from "./src/modules/pages/consent/consent-cookie";

export function register() {
  initialize();
}

/**
 * Request errors are forwarded to monitoring only for visitors who opted in on
 * the cookie notice: the forwarded event carries request details and, when
 * present, the visitor identifier from the analytics cookie.
 */
export const onRequestError: typeof forwardRequestError = (
  error,
  request,
  ...rest
) => {
  const header = request.headers.cookie;
  const cookies = Array.isArray(header) ? header.join("; ") : (header ?? "");
  if (parseConsent(cookies) !== ConsentChoice.ANALYTICS) return;

  return forwardRequestError(error, request, ...rest);
};
