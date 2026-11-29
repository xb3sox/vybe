import { requireSession } from "~/lib/auth/guards";

/** Everything in this group requires a signed-in user. */
export default async function ProtectedLayout(props: {
  children: React.ReactNode;
}) {
  await requireSession();

  return props.children;
}
