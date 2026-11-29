import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements as adminStatements } from "better-auth/plugins/admin/access";
import { defaultStatements } from "better-auth/plugins/organization/access";

const billing = ["create", "read", "update", "delete"] as const;

/** Organization-scoped access control (kit surface, disabled in Vybe). */
export const ac = createAccessControl({
  ...defaultStatements,
  billing,
});

/** Platform-level access control used by the Better Auth admin plugin. */
export const platformAc = createAccessControl(adminStatements);
