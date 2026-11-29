"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";

import { useTranslation } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { authClient } from "~/lib/auth/client";

import { wishlistIdsKey, wishlistIdsQuery, wishlistMutations } from "./lib/api";

interface SaveButtonProps {
  readonly experienceId: string;
  readonly title: string;
  readonly className?: string;
}

type Ids = { ids: string[] };

/**
 * The wishlist heart. Optimistic: it flips at once and rolls back if the server refuses.
 * Signed out, it sends the guest to sign in and brings them back to this page.
 */
export const SaveButton = ({
  experienceId,
  title,
  className,
}: SaveButtonProps) => {
  const { t } = useTranslation("wishlist");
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
    <button
      type="button"
      onClick={handleClick}
      aria-pressed={isSaved}
      aria-label={t(isSaved ? "save.remove" : "save.add", { title })}
      className={cn(
        "bg-card/90 text-foreground hover:text-primary grid size-11 place-items-center rounded-full shadow-sm backdrop-blur-sm transition-colors duration-150",
        className,
      )}
    >
      <Icons.Heart
        aria-hidden
        className={cn("size-5", isSaved && "text-primary fill-current")}
      />
    </button>
  );
};
