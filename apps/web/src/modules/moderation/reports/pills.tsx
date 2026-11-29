import { ReportStatus } from "@workspace/shared/constants";

import { Pill } from "../components/pill";

import type { PillTone } from "../components/pill";

const TONE: Record<ReportStatus, PillTone> = {
  [ReportStatus.OPEN]: "warning",
  [ReportStatus.RESOLVED]: "success",
  [ReportStatus.DISMISSED]: "quiet",
};

export const ReportStatusPill = ({
  status,
  label,
}: {
  readonly status: ReportStatus;
  readonly label: string;
}) => <Pill tone={TONE[status]}>{label}</Pill>;
