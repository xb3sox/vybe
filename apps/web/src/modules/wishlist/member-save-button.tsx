"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";

import { pathsConfig } from "~/config/paths";
import { authClient } from "~/lib/auth/client";

import { HeartButton } from "./heart-button";
import { wishlistIdsKey, wishlistIdsQuery, wishlistMutations } from "./lib/api";

import type { SaveButtonProps } from "./save-button";

type Ids = { ids: string[] };

/**
 * The heart with the session: optimistic, it flips at once and rolls back if the
 * server refuses. Loaded only when the visitor may be signed in (see `SaveButton`).
 */
export const MemberSaveButton = ({
  experienceId,
  title,
  className,
}: SaveButtonProps) => {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { data: session, isPending } = authClient.useSession();
  const isSignedIn = Boolean(session?.user);

  const userId = session?.user.id ?? "";
  const idsKey = wishlistIdsKey(userId);
  const { data } = useQuery({
    ...wishlistIdsQuery(userId),
    enabled: isSignedIn,
  });
  const isSaved = data?.ids.includes(experienceId) ?? false;

  const toggle = useMutation({
    ...wishlistMutations.set,
    onMutate: async ({ saved }) => {
      await queryClient.cancelQueries({ queryKey: idsKey });
      const previous = queryClient.getQueryData<Ids>(idsKey);

      queryClient.setQueryData<Ids>(idsKey, (current) => {
        const others = (current?.ids ?? []).filter((id) => id !== experienceId);

        return { ids: saved ? [...others, experienceId] : others };
      });

      return { previous };
    },
    onError: (_error, _input, context) => {
      queryClient.setQueryData(idsKey, context?.previous);
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: idsKey });
      /* On the wishlist page itself an unsaved card should leave the grid. */
      if (pathname.endsWith(pathsConfig.wishlist)) router.refresh();
    },
  });

  const handleClick = () => {
    /* The session is still loading: a tap now must not look like "signed out". */
    if (isPending) return;

    if (!isSignedIn) {
      router.push(
        `${pathsConfig.auth.login}?redirectTo=${encodeURIComponent(pathname)}`,
      );
      return;
    }

    toggle.mutate({ experienceId, saved: !isSaved });
  };

  return (
    <HeartButton
      title={title}
      saved={isSaved}
      onClick={handleClick}
      className={className}
    />
  );
};
