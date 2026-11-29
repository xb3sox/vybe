import { Icons } from "@workspace/ui-web/icons";

import { TurboLink } from "~/modules/common/turbo-link";

/** Back to the queue. The arrow flips in RTL. */
export const BackLink = ({
  href,
  children,
}: {
  readonly href: string;
  readonly children: React.ReactNode;
}) => (
  <TurboLink
    href={href}
    className="type-small text-muted-foreground hover:text-foreground inline-flex min-h-11 w-fit items-center gap-1.5 underline-offset-4 hover:underline"
  >
    <Icons.ChevronLeft className="size-4 rtl:rotate-180" aria-hidden />
    {children}
  </TurboLink>
);
