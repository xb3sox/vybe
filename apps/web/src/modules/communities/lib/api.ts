import { infiniteQueryOptions, mutationOptions } from "@tanstack/react-query";

import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/client";

const KEY = "communities";

export const commentsQuery = (postId: string) =>
  infiniteQueryOptions({
    queryKey: [KEY, "comments", postId],
    queryFn: ({ pageParam }) =>
      handle(api.communities.posts[":postId"].comments.$get)({
        param: { postId },
        query: pageParam ? { cursor: pageParam } : {},
      }),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 0,
  });

/** Every write returns the new state; the page re-reads the server render after it. */
export const communityMutations = {
  join: mutationOptions({
    mutationKey: [KEY, "join"],
    mutationFn: (slug: string) =>
      handle(api.communities[":slug"].membership.$put)({ param: { slug } }),
  }),
  leave: mutationOptions({
    mutationKey: [KEY, "leave"],
    mutationFn: (slug: string) =>
      handle(api.communities[":slug"].membership.$delete)({ param: { slug } }),
  }),
  removeMember: mutationOptions({
    mutationKey: [KEY, "remove-member"],
    mutationFn: (input: { slug: string; userId: string }) =>
      handle(api.communities[":slug"].members[":userId"].$delete)({
        param: input,
      }),
  }),
  createPost: mutationOptions({
    mutationKey: [KEY, "create-post"],
    mutationFn: (input: { slug: string; body: string }) =>
      handle(api.communities[":slug"].posts.$post)({
        param: { slug: input.slug },
        json: { body: input.body },
      }),
  }),
  editPost: mutationOptions({
    mutationKey: [KEY, "edit-post"],
    mutationFn: (input: { postId: string; body: string }) =>
      handle(api.communities.posts[":postId"].$patch)({
        param: { postId: input.postId },
        json: { body: input.body },
      }),
  }),
  deletePost: mutationOptions({
    mutationKey: [KEY, "delete-post"],
    mutationFn: (postId: string) =>
      handle(api.communities.posts[":postId"].$delete)({ param: { postId } }),
  }),
  setLiked: mutationOptions({
    mutationKey: [KEY, "like"],
    mutationFn: (input: { postId: string; liked: boolean }) =>
      input.liked
        ? handle(api.communities.posts[":postId"].like.$put)({
            param: { postId: input.postId },
          })
        : handle(api.communities.posts[":postId"].like.$delete)({
            param: { postId: input.postId },
          }),
  }),
  setPinned: mutationOptions({
    mutationKey: [KEY, "pin"],
    mutationFn: (input: { postId: string; pinned: boolean }) =>
      input.pinned
        ? handle(api.communities.posts[":postId"].pin.$put)({
            param: { postId: input.postId },
          })
        : handle(api.communities.posts[":postId"].pin.$delete)({
            param: { postId: input.postId },
          }),
  }),
  addComment: mutationOptions({
    mutationKey: [KEY, "add-comment"],
    mutationFn: (input: { postId: string; body: string }) =>
      handle(api.communities.posts[":postId"].comments.$post)({
        param: { postId: input.postId },
        json: { body: input.body },
      }),
  }),
  deleteComment: mutationOptions({
    mutationKey: [KEY, "delete-comment"],
    mutationFn: (commentId: string) =>
      handle(api.communities.comments[":commentId"].$delete)({
        param: { commentId },
      }),
  }),
};
