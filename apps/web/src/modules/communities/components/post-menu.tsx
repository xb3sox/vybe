"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { POST_MAX } from "@workspace/api/lib/communities";
import { useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui-web/dropdown-menu";
import { Icons } from "@workspace/ui-web/icons";
import {
  Modal,
  ModalBody,
  ModalClose,
  ModalContent,
  ModalDescription,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@workspace/ui-web/modal";
import { Spinner } from "@workspace/ui-web/spinner";
import { Textarea } from "@workspace/ui-web/textarea";
import { toast } from "@workspace/ui-web/toast";

import { communityMutations } from "../lib/api";

interface PostMenuProps {
  readonly postId: string;
  readonly body: string;
  /** The viewer wrote this post: edit and delete. */
  readonly isMine: boolean;
  /** The viewer owns the community: pin, and remove other people's posts. */
  readonly isOwner: boolean;
  readonly pinned: boolean;
}

type Dialog = "edit" | "delete" | "remove" | null;

/** Everything the author or the community owner can do to a post, behind one menu. */
export const PostMenu = ({
  postId,
  body,
  isMine,
  isOwner,
  pinned,
}: PostMenuProps) => {
  const { t } = useTranslation("communities");
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [draft, setDraft] = useState(body);

  const done = (message: string) => {
    setDialog(null);
    toast.add({ type: "success", title: message });
    router.refresh();
  };

  const edit = useMutation({
    ...communityMutations.editPost,
    onSuccess: () => done(t("posts.edit.saved")),
  });
  const remove = useMutation({
    ...communityMutations.deletePost,
    onSuccess: () => done(t(isMine ? "posts.deleted" : "posts.removed")),
  });
  const pin = useMutation({
    ...communityMutations.setPinned,
    onSuccess: (result) =>
      done(t(result.pinned ? "posts.pinnedToast" : "posts.unpinnedToast")),
  });

  if (!isMine && !isOwner) return null;

  const open = (next: Dialog) => {
    setDraft(body);
    setDialog(next);
  };
  const confirmKey = isMine ? "delete" : "remove";

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label={t("posts.menu.label")}
              className="text-muted-foreground hover:bg-accent grid size-11 place-items-center rounded-full"
            />
          }
        >
          <Icons.Ellipsis aria-hidden className="size-5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          {isMine && (
            <DropdownMenuItem className="min-h-11" onClick={() => open("edit")}>
              <Icons.Pencil aria-hidden className="size-4" />
              {t("posts.menu.edit")}
            </DropdownMenuItem>
          )}
          {isOwner && (
            <DropdownMenuItem
              className="min-h-11"
              onClick={() => pin.mutate({ postId, pinned: !pinned })}
            >
              <Icons.Star aria-hidden className="size-4" />
              {t(pinned ? "posts.menu.unpin" : "posts.menu.pin")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            className="text-destructive min-h-11"
            onClick={() => open(isMine ? "delete" : "remove")}
          >
            <Icons.Trash aria-hidden className="size-4" />
            {t(isMine ? "posts.menu.delete" : "posts.menu.remove")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Modal
        open={dialog === "edit"}
        dialog={{ onOpenChange: (next) => !next && setDialog(null) }}
        drawer={{ onOpenChange: (next) => !next && setDialog(null) }}
      >
        <ModalContent>
          <ModalHeader>
            <ModalTitle>{t("posts.edit.title")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <Textarea
              dir="auto"
              rows={5}
              value={draft}
              maxLength={POST_MAX}
              aria-label={t("posts.edit.title")}
              onChange={(event) => setDraft(event.target.value)}
              className="text-base"
            />
          </ModalBody>
          <ModalFooter>
            <ModalClose
              render={<Button variant="ghost" className="min-h-11" />}
            >
              {t("posts.edit.cancel")}
            </ModalClose>
            <Button
              className="min-h-11"
              disabled={edit.isPending || draft.trim().length < 2}
              onClick={() => edit.mutate({ postId, body: draft })}
            >
              {edit.isPending && <Spinner className="size-4" />}
              {t("posts.edit.save")}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <Modal
        open={dialog === "delete" || dialog === "remove"}
        dialog={{ onOpenChange: (next) => !next && setDialog(null) }}
        drawer={{ onOpenChange: (next) => !next && setDialog(null) }}
      >
        <ModalContent>
          <ModalHeader>
            <ModalTitle>{t(`posts.confirm.${confirmKey}Title`)}</ModalTitle>
            <ModalDescription>
              {t(`posts.confirm.${confirmKey}Body`)}
            </ModalDescription>
          </ModalHeader>
          <ModalFooter>
            <ModalClose
              render={<Button variant="ghost" className="min-h-11" />}
            >
              {t("posts.confirm.cancel")}
            </ModalClose>
            <Button
              variant="destructive"
              className="min-h-11"
              disabled={remove.isPending}
              onClick={() => remove.mutate(postId)}
            >
              {remove.isPending && <Spinner className="size-4" />}
              {t(`posts.confirm.${confirmKey}`)}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  );
};
