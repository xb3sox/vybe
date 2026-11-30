import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { BrandPanel } from "~/modules/common/components/brand-panel";
import { Logo } from "~/modules/common/components/logo";
import { NamespaceBundles } from "~/modules/common/namespace-bundles";
import { TurboLink } from "~/modules/common/turbo-link";

export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { t } = await getTranslation({ ns: "shell" });

  return (
    <main className="grid w-full flex-1 lg:grid-cols-2">
      <section className="flex h-full flex-col items-center justify-center p-6 lg:p-10">
        <header className="mb-auto flex self-start">
          <TurboLink
            href={pathsConfig.index}
            className="flex shrink-0 items-center rounded-lg"
            aria-label={t("brand.home")}
          >
            <Logo />
          </TurboLink>
        </header>
        <div className="mt-16 mb-auto flex w-full max-w-md flex-col gap-6 pb-16">
          {/* The forms read the `auth` strings in the browser; other pages do not ship them. */}
          <NamespaceBundles namespaces={["auth"]}>{children}</NamespaceBundles>
        </div>
      </section>

      <aside className="hidden lg:block">
        <BrandPanel
          title={t("brand.tagline")}
          description={t("brand.description")}
        />
      </aside>
    </main>
  );
}
