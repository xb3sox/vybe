"use client";

import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";

import { pathsConfig } from "~/config/paths";
import { useSignedInHint } from "~/modules/common/viewer";

import { HeartButton } from "./heart-button";

export interface SaveButtonProps {
  readonly experienceId: string;
  readonly title: string;
  readonly className?: string;
}

/* The auth client and the API client load only for members. */
const MemberSaveButton = dynamic(() =>
  import("./member-save-button").then((mod) => mod.MemberSaveButton),
);

/**
 * The wishlist heart. Signed out (the server saw no session), it sends the guest to
 * sign in and brings them back to this page; signed in, it is the optimistic toggle.
 */
export const SaveButton = (props: SaveButtonProps) => {
  const signedIn = useSignedInHint();
  const router = useRouter();
  const pathname = usePathname();

  if (signedIn !== false) return <MemberSaveButton {...props} />;

  return (
    <HeartButton
      title={props.title}
      saved={false}
      className={props.className}
      onClick={() =>
        router.push(
          `${pathsConfig.auth.login}?redirectTo=${encodeURIComponent(pathname)}`,
        )
      }
    />
  );
};
