import { mutationOptions } from "@tanstack/react-query";

import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/client";

import type { ReportReason } from "@workspace/api/lib/reports";
import type { ReportTargetType } from "@workspace/shared/constants";

const KEY = "profile";

export const profileMutations = {
  update: mutationOptions({
    mutationKey: [KEY, "update"],
    mutationFn: (json: { bio?: string; name?: string }) =>
      handle(api.profile.me.$patch)({ json }),
  }),
  report: mutationOptions({
    mutationKey: [KEY, "report"],
    mutationFn: (json: {
      targetType: ReportTargetType;
      targetId: string;
      reason: ReportReason;
      note?: string;
    }) => handle(api.reports.$post)({ json }),
  }),
};
