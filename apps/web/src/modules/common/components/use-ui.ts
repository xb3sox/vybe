"use client";

import { useMemo } from "react";

import { useTranslation } from "@workspace/i18n";

import { buildUiLabels } from "./ui-labels";

/** Words for the shared primitives, for client components. */
export const useUi = () => {
  const { t, i18n } = useTranslation("shell");

  return useMemo(() => buildUiLabels(t, i18n.language), [t, i18n.language]);
};
