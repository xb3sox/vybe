import { VybeLayout } from "./layout";

import type { EmailKit } from "../shared";
import type { PropsWithChildren } from "react";

/** Layout wired to the recipient's locale and the shared footer copy. */
export const Frame = ({
  kit,
  origin,
  preview,
  children,
}: PropsWithChildren<{ kit: EmailKit; origin: string; preview: string }>) => (
  <VybeLayout
    locale={kit.locale}
    origin={origin}
    preview={preview}
    footer={kit.t("common.footer")}
    help={kit.t("common.help")}
  >
    {children}
  </VybeLayout>
);
