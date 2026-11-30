import { Icons } from "@workspace/ui-web/icons";
import { SidebarInset, SidebarProvider } from "@workspace/ui-web/sidebar";

import { appConfig } from "~/config/app";
import { pathsConfig } from "~/config/paths";
import { requireAdmin } from "~/lib/auth/guards";
import { getTranslation } from "~/lib/i18n";
import { getSidebarDefaultOpen } from "~/lib/sidebar";
import { DashboardActionBar } from "~/modules/common/layout/dashboard/action-bar";
import { DashboardInset } from "~/modules/common/layout/dashboard/inset";
import { DashboardSidebar } from "~/modules/common/layout/dashboard/sidebar/index";
import { NamespaceBundles } from "~/modules/common/namespace-bundles";
import { TurboLink } from "~/modules/common/turbo-link";

import type { Menu } from "~/modules/common/layout/dashboard/sidebar/types";

/** Admin shell (kit sidebar). Admins only (404 otherwise), with two-factor enrolled and a session under 12 h. */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = await requireAdmin();
  const { t } = await getTranslation({ ns: "shell" });
  const { t: tm } = await getTranslation({ ns: "moderation" });

  /* "home" / "users" / "admin" resolve from the `common` namespace in the sidebar. */
  const menu: Menu = [
    {
      label: "admin",
      items: [
        {
          title: "home",
          href: pathsConfig.admin.index,
          icon: <Icons.Home />,
        },
        {
          title: t("admin.listings"),
          href: pathsConfig.admin.listings,
          exact: false,
          icon: <Icons.Compass />,
        },
        {
          title: "users",
          href: pathsConfig.admin.users.index,
          exact: false,
          icon: <Icons.UsersRound />,
        },
        {
          title: t("admin.reports"),
          href: pathsConfig.admin.reports,
          exact: false,
          icon: <Icons.AlertTriangle />,
        },
        {
          title: t("admin.payouts"),
          href: pathsConfig.admin.payouts,
          exact: false,
          icon: <Icons.HandCoins />,
        },
        {
          title: t("admin.content"),
          href: pathsConfig.admin.content,
          exact: false,
          icon: <Icons.MessageCircle />,
        },
        {
          title: tm("nav.operations"),
          href: pathsConfig.admin.operations,
          exact: false,
          icon: <Icons.Settings2 />,
        },
        {
          title: tm("nav.audit"),
          href: pathsConfig.admin.audit,
          exact: false,
          icon: <Icons.ChartNoAxesGantt />,
        },
      ],
    },
  ];

  return (
    <NamespaceBundles
      namespaces={[
        "admin",
        /* The sidebar account menu (sign out). */
        "auth",
        "billing",
        "dashboard",
        "moderation",
        "organization",
      ]}
    >
      <SidebarProvider defaultOpen={await getSidebarDefaultOpen()}>
        <DashboardSidebar
          user={user}
          menu={menu}
          header={
            <TurboLink
              href={pathsConfig.index}
              className="flex items-center gap-3 p-2 transition-[padding] group-data-[collapsible=icon]:p-0.5"
            >
              <Icons.Logo className="text-primary h-8 transition-[width,height]" />
              <span className="text-lg font-semibold group-data-[collapsible=icon]:hidden">
                {appConfig.name}
              </span>
            </TurboLink>
          }
        />
        <SidebarInset>
          <DashboardActionBar menu={menu} />
          <DashboardInset>{children}</DashboardInset>
        </SidebarInset>
      </SidebarProvider>
    </NamespaceBundles>
  );
}
