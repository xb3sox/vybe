"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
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
import { toast } from "@workspace/ui-web/toast";

import { blockUser, messagesKeys } from "./lib/client";

/** Confirms blocking the other person. Unblocking needs no confirmation (it is the safe side). */
export const BlockDialog = ({
  open,
  onClose,
  userId,
  name,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
  name: string;
  /** Called after the block is saved, so the conversation can re-read whether it is writable. */
  onChanged: () => void;
}) => {
  const { t } = useTranslation("messages");
  const queryClient = useQueryClient();

  const block = useMutation({
    mutationFn: () => blockUser(userId),
    onSuccess: () => {
      toast.add({ type: "success", title: t("block.done", { name }) });
      void queryClient.invalidateQueries({ queryKey: messagesKeys.threads });
      onChanged();
      onClose();
    },
  });

  const handleOpenChange = (next: boolean) => {
    if (!next) onClose();
  };

  return (
    <Modal
      open={open}
      dialog={{ onOpenChange: handleOpenChange }}
      drawer={{ onOpenChange: handleOpenChange }}
    >
      <ModalContent>
        <ModalHeader>
          <ModalTitle>{t("block.title", { name })}</ModalTitle>
          <ModalDescription>{t("block.body")}</ModalDescription>
        </ModalHeader>
        <ModalBody />
        <ModalFooter>
          <ModalClose render={<Button variant="ghost" className="min-h-11" />}>
            {t("block.cancel")}
          </ModalClose>
          <Button
            variant="destructive"
            className="min-h-11"
            disabled={block.isPending}
            onClick={() => block.mutate()}
          >
            {block.isPending ? (
              <Spinner className="size-4" />
            ) : (
              t("block.confirm")
            )}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};
