import { getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { AdminPage } from "~/modules/moderation/components/admin-page";
import { ContentList } from "~/modules/moderation/content/content-list";
import { getContent } from "~/modules/moderation/lib/api";
import { oneOf, pageOf } from "~/modules/moderation/lib/params";

import type { SearchParams } from "~/modules/moderation/lib/params";

export const generateMetadata = getMetadata({
  title: "moderation:content.title",
  description: "moderation:content.description",
});

export default async function AdminContentPage(props: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await props.searchParams;
  const { t } = await getTranslation({ ns: "moderation" });

  const kind = oneOf(params, "kind", ["post", "review"] as const) ?? "post";
  const hidden = oneOf(params, "hidden", ["true", "false"] as const);

  const data = await getContent({
    page: String(pageOf(params)),
    kind: kind === "post" ? "POST" : "REVIEW",
    ...(hidden ? { hidden } : {}),
  });

  return (
    <AdminPage
      title={t("content.title")}
      description={t("content.description")}
    >
      <ContentList data={data} kind={kind} hidden={hidden} />
    </AdminPage>
  );
}
