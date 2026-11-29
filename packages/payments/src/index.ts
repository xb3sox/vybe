import { NodeEnv } from "@workspace/shared/constants";

import { createFakeProvider } from "./providers/fake";
import { createMoyasarProvider } from "./providers/moyasar";
import { PaymentErrorCode, paymentError } from "./types";

import type { FakeProviderConfig } from "./providers/fake";
import type { PaymentProvider } from "./types";

export * from "./types";
export { createMoyasarProvider, moyasarMethod } from "./providers/moyasar";
export {
  createFakeProvider,
  fakePaymentControls,
  FAKE_SIGNATURE_HEADER,
} from "./providers/fake";

export interface PaymentProviderConfig extends FakeProviderConfig {
  nodeEnv: string;
  /** Public base URL of the app (used to decide if a production run is local). */
  appUrl: string;
  moyasarSecretKey?: string;
  moyasarWebhookSecret?: string;
  moyasarApiUrl?: string;
  allowFake?: boolean;
  fetch?: typeof fetch;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const isLocalUrl = (url: string) => {
  try {
    return LOCAL_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
};

/**
 * Picks the provider. Fails closed: production without Moyasar keys throws
 * (the fake is only allowed in production for an explicit local run).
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

  if (isProduction && !(config.allowFake && isLocalUrl(config.appUrl))) {
    throw paymentError(
      PaymentErrorCode.CONFIG,
      "MOYASAR_SECRET_KEY is required in production; the fake provider is disabled.",
    );
  }

  return createFakeProvider({ simulatorUrl: config.simulatorUrl });
};
