import { mutationOptions, queryOptions } from "@tanstack/react-query";

import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/client";
import { authClient } from "~/lib/auth/client";

const KEY = "user";

const queries = {
  deletion: {
    blockers: (userId: string | undefined) =>
      queryOptions({
        queryKey: [KEY, "deletion", userId],
        queryFn: () => handle(api.user.deletion.$get)(),
      }),
  },
  sessions: {
    getAll: (userId: string | undefined) =>
      queryOptions({
        queryKey: [KEY, "sessions", userId],
        queryFn: () => handle(api.user.sessions.$get)(),
      }),
  },
  invitations: {
    getAll: (userId: string | undefined) =>
      queryOptions({
        queryKey: [KEY, "invitations", userId],
        queryFn: () =>
          authClient.organization.listUserInvitations({
            fetchOptions: { throw: true },
          }),
      }),
  },
};

const mutations = {
  sessions: {
    revoke: mutationOptions({
      mutationKey: [KEY, "sessions", "revoke"],
      mutationFn: (id: string) =>
        handle(api.user.sessions[":id"].revoke.$post)({ param: { id } }),
    }),
  },
  /* Tombstone deletion (never a hard delete) and the PDPL data export, both re-authenticated. */
  delete: mutationOptions({
    mutationKey: [KEY, "delete"],
    mutationFn: (password?: string) =>
      handle(api.user.deletion.$post)({ json: { password } }),
  }),
  export: mutationOptions({
    mutationKey: [KEY, "export"],
    mutationFn: (password?: string) =>
      handle(api.user.export.$post)({ json: { password } }),
  }),
  update: mutationOptions({
    mutationKey: [KEY, "update"],
    mutationFn: (params: Parameters<typeof authClient.updateUser>[0]) =>
      authClient.updateUser(params),
  }),
};

export const user = {
  queries,
  mutations,
} as const;
