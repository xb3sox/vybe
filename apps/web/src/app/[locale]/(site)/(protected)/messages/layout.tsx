import { InboxShell } from "~/modules/messages/inbox-shell";
import { getThreads } from "~/modules/messages/lib/server";

/** Conversation list on the start side, the open conversation beside it (one at a time on phones). */
export default async function MessagesLayout(props: {
  children: React.ReactNode;
}) {
  const threads = await getThreads();

  return <InboxShell threads={threads}>{props.children}</InboxShell>;
}
