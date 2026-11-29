import { notFound } from "next/navigation";

import { requireSession } from "~/lib/auth/guards";
import { getMetadata } from "~/lib/metadata";
import { getFirstMessages, getThread } from "~/modules/messages/lib/server";
import { ThreadView } from "~/modules/messages/thread-view";

export const generateMetadata = getMetadata({
  title: "messages:title",
  description: "messages:description",
});

export default async function ThreadPage(props: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, session] = await Promise.all([props.params, requireSession()]);
  const [thread, first] = await Promise.all([
    getThread(id),
    getFirstMessages(id),
  ]);

  /* Not yours or unknown: the API answers 404 either way. */
  if (!thread || !first) notFound();

  return (
    <ThreadView key={id} thread={thread} initial={first} me={session.user.id} />
  );
}
