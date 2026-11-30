import { DatabaseHooks } from "../types";
import { create } from "./create";
import { deleteUser } from "./delete";
import { update } from "./update";

export const user = {
  create,
  update,
  delete: deleteUser,
} satisfies NonNullable<DatabaseHooks["user"]>;
