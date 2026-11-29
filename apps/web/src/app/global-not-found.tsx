import "~/assets/styles/globals.css";
import { headers } from "next/headers";

import { appConfig } from "~/config/app";
import { Providers } from "~/lib/providers/providers";
import { BaseLayout } from "~/modules/common/layout/base";
import { NotFound } from "~/modules/common/not-found";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Not found",
  robots: { index: false, follow: false },
};

export default async function GlobalNotFound() {
  /* CSP nonce from `proxy.ts` (see the locale layout). */
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <BaseLayout locale={appConfig.locale} nonce={nonce}>
      <Providers locale={appConfig.locale} nonce={nonce}>
        <NotFound locale={appConfig.locale} />
      </Providers>
    </BaseLayout>
  );
}
