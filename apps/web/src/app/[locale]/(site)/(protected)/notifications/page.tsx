import { getLocale } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { getNotifications } from "~/modules/notifications/lib/server";
import { NotificationsView } from "~/modules/notifications/notifications-view";

export const generateMetadata = getMetadata({
  title: "notifications:title",
  description: "notifications:description",
});

const first = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export default async function NotificationsPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, locale] = await Promise.all([props.searchParams, getLocale()]);
  const requested = Number(first(params.page));
  const unreadOnly = first(params.unread) === "true";
  const data = await getNotifications(
    Number.isInteger(requested) && requested > 0 ? requested : 1,
    unreadOnly,
  );

  return (
    <NotificationsView data={data} unreadOnly={unreadOnly} locale={locale} />
  );
}
