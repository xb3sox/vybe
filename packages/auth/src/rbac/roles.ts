import {
  adminAc as platformAdminAc,
  userAc as platformUserAc,
} from "better-auth/plugins/admin/access";
import {
  adminAc,
  memberAc,
  ownerAc,
} from "better-auth/plugins/organization/access";

import { UserRole } from "@workspace/shared/constants";

import { ac, platformAc } from "./permissions";

const member = ac.newRole({
  billing: ["read"],
  ...memberAc.statements,
});

const admin = ac.newRole({
  billing: ["create", "read"],
  ...adminAc.statements,
});

const owner = ac.newRole({
  billing: ["create", "read", "update", "delete"],
  ...ownerAc.statements,
});

export const roles = {
  member,
  admin,
  owner,
} as const;

/**
 * Vybe platform roles (`user.role`). GUEST and HOST carry no admin-plugin
 * permissions; what a HOST may do is enforced by `requireRole` in the API.
 */
export const platformRoles = {
  [UserRole.GUEST]: platformAc.newRole(platformUserAc.statements),
  [UserRole.HOST]: platformAc.newRole(platformUserAc.statements),
  [UserRole.ADMIN]: platformAc.newRole(platformAdminAc.statements),
} as const;
