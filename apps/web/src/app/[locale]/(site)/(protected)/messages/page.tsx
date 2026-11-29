import { Icons } from "@workspace/ui-web/icons";

import { getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { EmptyState } from "~/modules/common/components/empty-state";
import { getThreads } from "~/modules/messages/lib/server";

export const generateMetadata = getMetadata({
  title: "messages:title",
  description: "messages:description",
});

/** Desktop only (the shell hides this pane on phones): nothing is open yet. */
export default async function MessagesPage() {
  const [{ t }, threads] = await Promise.all([
    getTranslation({ ns: "messages" }),
    getThreads(),
  ]);

  if (!threads || threads.items.length === 0) return null;

  return (
    <div className="m-auto p-6">
      <EmptyState
        icon={<Icons.MessageCircle className="size-8" aria-hidden />}
        title={t("inbox.select.title")}
        description={t("inbox.select.body")}
      />
    </div>
  );
}
