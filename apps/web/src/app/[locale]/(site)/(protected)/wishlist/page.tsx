import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "wishlist:title",
  description: "wishlist:description",
});

export default function WishlistPage() {
  return (
    <PlaceholderPage
      title="wishlist:title"
      description="wishlist:description"
    />
  );
}
