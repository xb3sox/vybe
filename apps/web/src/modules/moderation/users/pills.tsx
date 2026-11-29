import { UserRole } from "@workspace/shared/constants";

import { Pill } from "../components/pill";

import type { PillTone } from "../components/pill";

const ROLE_TONE: Record<UserRole, PillTone> = {
  [UserRole.GUEST]: "quiet",
  [UserRole.HOST]: "neutral",
  [UserRole.ADMIN]: "warning",
};

export const RolePill = ({
  role,
  label,
}: {
  readonly role: UserRole;
  readonly label: string;
}) => <Pill tone={ROLE_TONE[role]}>{label}</Pill>;

export const UserStatusPill = ({
  banned,
  deleted,
  labels,
}: {
  readonly banned: boolean;
  readonly deleted: boolean;
  readonly labels: { active: string; suspended: string; deleted: string };
}) => {
  if (deleted) {
    return <Pill tone="quiet">{labels.deleted}</Pill>;
  }

  return banned ? (
    <Pill tone="danger">{labels.suspended}</Pill>
  ) : (
    <Pill tone="success">{labels.active}</Pill>
  );
};
