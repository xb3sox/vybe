"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { toast } from "@workspace/ui-web/toast-manager";

/* The toast components (base-ui toast, swipe and focus handling) load with the first toast. */
const ToastViewport = dynamic(
  () => import("@workspace/ui-web/toast").then((mod) => mod.Toaster),
  { ssr: false },
);

/** Mounts the toast viewport on the first toast; toasts raised meanwhile are replayed. */
export const Toaster = () => {
  const [needed, setNeeded] = useState(false);

  useEffect(() => toast.onDemand(() => setNeeded(true)), []);

  return needed ? <ToastViewport /> : null;
};

export { toast };
