import { getTranslation } from "~/lib/i18n";
import { BottomTabBar } from "~/modules/common/layout/site/bottom-tab-bar";
import { SiteFooter } from "~/modules/common/layout/site/footer";
import { SiteHeader } from "~/modules/common/layout/site/header";
import { ConsentNotice } from "~/modules/pages/consent/consent-notice";
import { getConsentOnServer } from "~/modules/pages/consent/consent.server";

/** Shared guest shell: desktop header + mobile bottom tab bar. */
export default async function SiteLayout(props: { children: React.ReactNode }) {
  const consent = await getConsentOnServer();
  const { t } = await getTranslation({ ns: "shell" });

  return (
    <>
      <a
        href="#main"
        className="bg-background text-foreground focus-visible:ring-ring sr-only z-50 rounded-md px-4 py-2 focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus-visible:ring-2"
      >
        {t("skipToContent")}
      </a>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="w-full flex-1 outline-none">
        {props.children}
      </main>
      <SiteFooter />
      {/* Spacer so content is never hidden behind the fixed tab bar */}
      <div
        aria-hidden
        className="h-[calc(3.5rem+env(safe-area-inset-bottom))] md:hidden"
      />
      <BottomTabBar />
      <ConsentNotice initialChoice={consent} />
    </>
  );
}
