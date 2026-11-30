import { appConfig } from "~/config/app";

/* No `env.config` import: this ships to the browser with the API client (see `config/app.ts`). */
export const getBaseUrl = () => {
  if (typeof window !== "undefined") return window.location.origin;
  if (appConfig.url) return appConfig.url;
  // eslint-disable-next-line no-restricted-properties, turbo/no-undeclared-env-vars
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  // eslint-disable-next-line no-restricted-properties, turbo/no-undeclared-env-vars
  return `http://localhost:${process.env.PORT ?? 3200}`;
};
