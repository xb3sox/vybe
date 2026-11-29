import { getLocale } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { HostReviewsView } from "~/modules/reviews/host/host-reviews-view";
import { getHostReviews } from "~/modules/reviews/lib/server";

export const generateMetadata = getMetadata({
  title: "reviews:host.title",
  description: "reviews:host.description",
});

const first = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export default async function HostReviewsPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, locale] = await Promise.all([props.searchParams, getLocale()]);
  const requested = Number(first(params.page));
  const unreplied = first(params.unreplied) === "true";
  const data = await getHostReviews(
    Number.isInteger(requested) && requested > 0 ? requested : 1,
    unreplied,
  );

  return <HostReviewsView data={data} unreplied={unreplied} locale={locale} />;
}
