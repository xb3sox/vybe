import { BottomTabBar } from "~/modules/common/layout/site/bottom-tab-bar";
import { SiteFooter } from "~/modules/common/layout/site/footer";
import { SiteHeader } from "~/modules/common/layout/site/header";
import { ConsentNotice } from "~/modules/pages/consent/consent-notice";

/** Shared guest shell: desktop header + mobile bottom tab bar. */
export default function SiteLayout(props: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main className="w-full flex-1">{props.children}</main>
      <SiteFooter />
      {/* Spacer so content is never hidden behind the fixed tab bar */}
      <div
        aria-hidden
        className="h-[calc(3.5rem+env(safe-area-inset-bottom))] md:hidden"
      />
      <BottomTabBar />
      <ConsentNotice />
    </>
  );
}
