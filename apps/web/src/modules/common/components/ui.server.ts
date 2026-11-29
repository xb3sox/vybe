import { getLocale, getTranslation } from "~/lib/i18n";

import { buildUiLabels } from "./ui-labels";

/** Words for the shared primitives, for server components. */
export const getUi = async (passedLocale?: string) => {
  const locale = passedLocale ?? (await getLocale());
  const { t } = await getTranslation({ ns: "shell", locale });

  return buildUiLabels(t, locale);
};
