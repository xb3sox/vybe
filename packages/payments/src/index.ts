import { NodeEnv } from "@workspace/shared/constants";

import { createFakeProvider } from "./providers/fake";
import { createMoyasarProvider } from "./providers/moyasar";
import { PaymentErrorCode, paymentError } from "./types";

import type { FakeProviderConfig } from "./providers/fake";
import type { PaymentProvider } from "./types";

export * from "./types";
export {
  createMoyasarProvider,
  moyasarMethod,
  MOYASAR_MINIMUM_HALALAS,
} from "./providers/moyasar";
export {
  FAKE_MINIMUM_HALALAS,
  createFakeProvider,
  fakePaymentControls,
  FAKE_SIGNATURE_HEADER,
} from "./providers/fake";

export interface PaymentProviderConfig extends FakeProviderConfig {
  nodeEnv: string;
  moyasarSecretKey?: string;
  moyasarWebhookSecret?: string;
  moyasarApiUrl?: string;
  fetch?: typeof fetch;
}

/**
 * Picks the provider. Fails closed: with NODE_ENV=production the fake provider
 * is NEVER used, whatever the URL or flags — missing Moyasar keys throw.
 * Local production-build smoke tests run the build with NODE_ENV=test.
 */
export const createPaymentProvider = (
  config: PaymentProviderConfig,
): PaymentProvider => {
  const isProduction = config.nodeEnv === NodeEnv.PRODUCTION;

  if (config.moyasarSecretKey) {
    if (!config.moyasarWebhookSecret) {
      throw paymentError(
        PaymentErrorCode.CONFIG,
        "MOYASAR_WEBHOOK_SECRET is required with MOYASAR_SECRET_KEY.",
      );
    }
    /* Test keys are allowed in production builds (staging); webhooks reject mode mismatches. */
    return createMoyasarProvider({
      secretKey: config.moyasarSecretKey,
      webhookSecret: config.moyasarWebhookSecret,
      apiUrl: config.moyasarApiUrl,
      fetch: config.fetch,
    });
  }

  if (isProduction) {
    throw paymentError(
      PaymentErrorCode.CONFIG,
      "MOYASAR_SECRET_KEY is required in production; the fake provider is disabled.",
    );
  }

  return createFakeProvider({ simulatorUrl: config.simulatorUrl });
};
