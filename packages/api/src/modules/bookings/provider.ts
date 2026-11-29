import { createPaymentProvider } from "@workspace/payments";
import { env } from "@workspace/payments/env";

import type { PaymentProvider } from "@workspace/payments";

let cached: PaymentProvider | null = null;
let override: PaymentProvider | null = null;

export const appUrl = () =>
  (env.URL ?? env.NEXT_PUBLIC_URL ?? "http://localhost:3200").replace(
    /\/$/,
    "",
  );

/** Arabic is the unprefixed default locale; English lives under `/en`. */
export const localePath = (locale: string, path: string) =>
  `${appUrl()}${locale === "en" ? "/en" : ""}${path}`;

/** The configured provider. Throws (fails closed) when production has no Moyasar keys. */
export const getPaymentProvider = (): PaymentProvider => {
  if (override) return override;

  cached ??= createPaymentProvider({
    nodeEnv: env.NODE_ENV,
    appUrl: appUrl(),
    moyasarSecretKey: env.MOYASAR_SECRET_KEY || undefined,
    moyasarWebhookSecret: env.MOYASAR_WEBHOOK_SECRET || undefined,
    moyasarApiUrl: env.MOYASAR_API_URL,
    allowFake: env.PAYMENTS_ALLOW_FAKE === "1",
    simulatorUrl: (providerRef, locale) =>
      localePath(
        locale,
        `/checkout/pay?ref=${encodeURIComponent(providerRef)}`,
      ),
  });

  return cached;
};

/** Tests only: swap the provider (e.g. a failing one). Pass null to restore. */
export const setPaymentProviderForTests = (
  provider: PaymentProvider | null,
) => {
  override = provider;
};
