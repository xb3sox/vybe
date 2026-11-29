"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { UserRole } from "@workspace/auth";
import { useTranslation } from "@workspace/i18n";
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui-web/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui-web/dropdown-menu";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { auth } from "~/modules/auth/lib/api";
import { TurboLink } from "~/modules/common/turbo-link";

import type { User } from "@workspace/auth";

export const UserMenu = ({ user }: { user: User }) => {
  const { t } = useTranslation("shell");
  const router = useRouter();
  const queryClient = useQueryClient();

  const signOut = useMutation({
    ...auth.mutations.signOut,
    onSuccess: () => {
      /* Private data (notifications, wishlist hearts) must not outlive the session. */
      queryClient.clear();
      router.replace(pathsConfig.index);
      router.refresh();
    },
  });

  const isAdmin = user.role === UserRole.ADMIN;
  const isHost = user.role === UserRole.HOST || isAdmin;

  const links = [
    { href: pathsConfig.profile(user.id), label: t("nav.profile") },
    { href: pathsConfig.trips, label: t("nav.trips") },
    { href: pathsConfig.wishlist, label: t("nav.wishlist") },
    { href: pathsConfig.messages, label: t("nav.messages") },
    { href: pathsConfig.account.index, label: t("nav.account") },
    ...(isHost
      ? [{ href: pathsConfig.host.index, label: t("nav.hostDashboard") }]
      : []),
    ...(isAdmin
      ? [{ href: pathsConfig.admin.index, label: t("nav.admin") }]
      : []),
  ];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("nav.userMenu")}
        className="focus-visible:ring-ring cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
      >
        <Avatar className="size-9">
          <AvatarImage src={user.image ?? undefined} alt={user.name} />
          <AvatarFallback className="bg-accent text-accent-foreground font-heading font-medium">
            {Array.from(user.name.trim())[0]?.toUpperCase() ?? (
              <Icons.UserRound className="size-5" />
            )}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="truncate font-medium">
            {user.name}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {links.map((link) => (
            <DropdownMenuItem
              key={link.href}
              render={<TurboLink href={link.href}>{link.label}</TurboLink>}
            />
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => signOut.mutate(undefined)}>
          <Icons.LogOut className="size-4" />
          {t("nav.signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
