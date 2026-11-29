"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { toast } from "~/modules/common/toast";

/**
 * Runs one admin mutation: pending flag, localized error toast (the API message is already
 * translated), success toast, then a server refresh so lists and counts show the new state.
 */
export const useAction = () => {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);

  const run = async (
    action: () => Promise<unknown>,
    successMessage: string,
  ) => {
    setIsPending(true);

    try {
      await action();
      toast.add({ title: successMessage, type: "success" });
      router.refresh();
      return true;
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : String(error),
        type: "error",
      });
      return false;
    } finally {
      setIsPending(false);
    }
  };

  return { run, isPending };
};
