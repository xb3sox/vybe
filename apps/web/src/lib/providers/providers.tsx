import { NuqsAdapter } from "nuqs/adapters/next/app";

import {
  coreNamespaces,
  I18nProvider,
  loadLocaleResources,
} from "@workspace/i18n";

import { appConfig } from "~/config/app";
import { QueryClientProvider } from "~/lib/query/client";

import { MotionProvider } from "./motion";
import { TelemetryProvider } from "./telemetry";
import { ThemeProvider } from "./theme";

interface ProvidersProps {
  readonly children: React.ReactNode;
  readonly locale: string;
  /** CSP nonce for the inline theme script. */
  readonly nonce?: string;
}

export const Providers = async ({
  children,
  locale,
  nonce,
}: ProvidersProps) => {
  const resources = await loadLocaleResources(locale);

  return (
    <I18nProvider
      locale={locale}
      defaultLocale={appConfig.locale}
      resources={resources}
      ns={coreNamespaces}
    >
      <QueryClientProvider>
        <NuqsAdapter>
          <TelemetryProvider>
            <ThemeProvider nonce={nonce}>
              <MotionProvider>{children}</MotionProvider>
            </ThemeProvider>
          </TelemetryProvider>
        </NuqsAdapter>
      </QueryClientProvider>
    </I18nProvider>
  );
};
