import { requireSession } from "~/lib/auth/guards";
import { InboxShell } from "~/modules/messages/inbox-shell";
import { getThreads } from "~/modules/messages/lib/server";

/** Conversation list on the start side, the open conversation beside it (one at a time on phones). */
export default async function MessagesLayout(props: {
  children: React.ReactNode;
}) {
  const [session, threads] = await Promise.all([
    requireSession(),
    getThreads(),
  ]);

  return (
    <InboxShell threads={threads} userId={session.user.id}>
      {props.children}
    </InboxShell>
  );
}
