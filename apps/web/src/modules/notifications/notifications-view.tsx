import { formatNumber } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import {
  PageContainer,
  PageHeader,
} from "~/modules/common/components/headings";
import { Pager, pageNumbers } from "~/modules/common/components/pager";
import { TurboLink } from "~/modules/common/turbo-link";

import { MarkAllButton } from "./mark-all-button";
import { NotificationRow } from "./notification-row";

import type { NotificationsData } from "./lib/server";

interface NotificationsViewProps {
  readonly data: NotificationsData;
  readonly unreadOnly: boolean;
  readonly locale: string;
}

const tabClass =
  "type-small inline-flex h-11 items-center rounded-full border px-4 font-medium transition-colors duration-150";

/** `/notifications`: every notification, newest first, with an unread filter. */
export const NotificationsView = async ({
  data,
  unreadOnly,
  locale,
}: NotificationsViewProps) => {
  const { t } = await getTranslation({ ns: "notifications", locale });
  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const numbers = pageNumbers(data.page, totalPages, locale);
  const base = pathsConfig.notifications;
  const tabs = [
    { key: "all", href: base, active: !unreadOnly },
    { key: "unread", href: `${base}?unread=true`, active: unreadOnly },
  ] as const;
  const emptyKey = unreadOnly ? "page.emptyUnread" : "page.emptyAll";

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={<MarkAllButton disabled={data.unreadCount === 0} />}
        after={
          <nav aria-label={t("page.filters")} className="flex gap-2">
            {tabs.map((tab) => (
              <TurboLink
                key={tab.key}
                href={tab.href}
                aria-current={tab.active ? "page" : undefined}
                className={cn(
                  tabClass,
                  tab.active
                    ? "bg-foreground text-background border-transparent"
                    : "hover:bg-accent",
                )}
              >
                {t(`page.${tab.key}`)}
                {tab.key === "unread" && data.unreadCount > 0 && (
                  <span className="type-numeric ms-2">
                    {formatNumber(data.unreadCount, { locale })}
                  </span>
                )}
              </TurboLink>
            ))}
          </nav>
        }
      />

      {data.items.length === 0 ? (
        <EmptyState
          icon={<Icons.Bell aria-hidden className="size-8" />}
          title={t(`${emptyKey}.title`)}
          description={t(`${emptyKey}.body`)}
        />
      ) : (
        <ul className="bg-card divide-border divide-y overflow-hidden rounded-xl border">
          {data.items.map((item) => (
            <li key={item.id}>
              <NotificationRow notification={item} />
            </li>
          ))}
        </ul>
      )}

      <Pager
        page={data.page}
        totalPages={totalPages}
        hrefFor={(page) =>
          `${base}?${unreadOnly ? "unread=true&" : ""}page=${page}`
        }
        labels={{
          nav: t("page.pages"),
          previous: t("page.previous"),
          next: t("page.next"),
          current: t("page.current", numbers),
        }}
      />
    </PageContainer>
  );
};
