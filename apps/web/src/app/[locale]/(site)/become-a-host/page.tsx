import { getFreshSession } from "~/lib/auth/server";
import { getLocale } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { BecomeView } from "~/modules/host/become/become-view";

export const generateMetadata = getMetadata({
  title: "host:becomeAHost.title",
  description: "host:becomeAHost.description",
});

/** Public pitch + earnings preview; the start step adapts to who is looking. */
export default async function BecomeAHostPage() {
  const [session, locale] = await Promise.all([getFreshSession(), getLocale()]);
  const user = session?.user;

  return (
    <BecomeView
      locale={locale}
      viewer={
        user
          ? {
              name: user.name,
              role: user.role ?? "",
              emailVerified: user.emailVerified,
              hostRevokedByAdmin: user.hostRevokedByAdmin,
            }
          : null
      }
    />
  );
}
