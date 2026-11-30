import { buttonVariants } from "@workspace/ui-web/button";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { NamespaceBundles } from "~/modules/common/namespace-bundles";
import { TurboLink } from "~/modules/common/turbo-link";

export default async function AccountLayout(props: {
  children: React.ReactNode;
}) {
  const { t } = await getTranslation({ ns: "common" });

  const links = [
    { href: pathsConfig.account.index, label: t("general") },
    { href: pathsConfig.account.security, label: t("security") },
  ];

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8">
      <h1 className="sr-only">{t("settings")}</h1>
      <nav aria-label={t("settings")}>
        <ul className="flex gap-2">
          {links.map((link) => (
            <li key={link.href}>
              <TurboLink
                href={link.href}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                {link.label}
              </TurboLink>
            </li>
          ))}
        </ul>
      </nav>
      {/* Account settings read the `auth` strings in the browser (forms, password fields). */}
      <NamespaceBundles namespaces={["auth"]}>
        {props.children}
      </NamespaceBundles>
    </div>
  );
}
