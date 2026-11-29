"use client";

import { useMutation } from "@tanstack/react-query";

import { Button } from "@workspace/ui-web/button";
import { Spinner } from "@workspace/ui-web/spinner";

import { bookingsMutations } from "../lib/api";

/** Re-opens the provider's hosted page for a pending charge (same charge, no new booking). */
export const ResumePayment = ({
  bookingId,
  label,
}: {
  bookingId: string;
  label: string;
}) => {
  const pay = useMutation({
    ...bookingsMutations.pay,
    onSuccess: (result) => window.location.assign(result.redirectUrl),
  });

  return (
    <Button
      className="min-h-11"
      disabled={pay.isPending}
      onClick={() => pay.mutate(bookingId)}
    >
      {pay.isPending ? <Spinner className="size-4" /> : label}
    </Button>
  );
};
