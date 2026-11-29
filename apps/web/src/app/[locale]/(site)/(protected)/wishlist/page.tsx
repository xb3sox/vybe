import { getLocale } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { getWishlist } from "~/modules/wishlist/lib/server";
import { WishlistView } from "~/modules/wishlist/wishlist-view";

export const generateMetadata = getMetadata({
  title: "wishlist:title",
  description: "wishlist:description",
});

export default async function WishlistPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ page }, locale] = await Promise.all([
    props.searchParams,
    getLocale(),
  ]);
  const requested = Number(Array.isArray(page) ? page[0] : page);
  const data = await getWishlist(
    Number.isInteger(requested) && requested > 0 ? requested : 1,
    locale,
  );

  return <WishlistView data={data} locale={locale} />;
}
