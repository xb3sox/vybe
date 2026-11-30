"use client";

import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { useTranslation } from "@workspace/i18n";
import { BookingStatus } from "@workspace/shared/constants";
import { Button, buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";
import { Spinner } from "@workspace/ui-web/spinner";

import { pathsConfig } from "~/config/paths";
import { trackEvent } from "~/lib/analytics/events";
import { EmptyState } from "~/modules/common/components/empty-state";
import { LogoMark } from "~/modules/common/components/logo";
import { TurboLink } from "~/modules/common/turbo-link";

import { bookingsMutations } from "../lib/api";
import { ResumePayment } from "../trip/resume-payment";

const ATTEMPTS = 6;
const INTERVAL_MS = 1500;

type View = "checking" | "confirmed" | "amended" | "pending" | "failed";

/**
 * Landing page after the hosted payment. It never trusts the redirect: it asks
 * our API to fetch the payment from the provider, retrying briefly while the
 * provider is still settling.
 */
export const ReturnStatus = ({
  bookingId,
  isAmend,
}: {
  bookingId: string;
  isAmend: boolean;
}) => {
  const { t } = useTranslation("bookings");
  const [view, setView] = useState<View>("checking");
  const attempts = useRef(0);
  const sync = useMutation({
    ...bookingsMutations.sync,
    onError: () => setView("pending"),
  });
  const { mutateAsync } = sync;
  const tracked = useRef<View | null>(null);

  /* Once per outcome: an amend is tracked as its own kind, never as a new booking. */
  useEffect(() => {
    if (tracked.current === view) return;
    const kind = isAmend ? "amend" : "booking";
    if (view === "confirmed" || view === "amended") {
      tracked.current = view;
      void trackEvent("payment_succeeded", { kind });
    } else if (view === "failed") {
      tracked.current = view;
      void trackEvent("payment_failed", { kind });
    }
  }, [view, isAmend]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      attempts.current += 1;
      const result = await mutateAsync(bookingId).catch(() => null);
      if (cancelled || !result) return;

      if (
        result.status === BookingStatus.CONFIRMED &&
        !result.hasPendingCharge
      ) {
        setView(isAmend ? "amended" : "confirmed");
      } else if (
        result.status === BookingStatus.EXPIRED ||
        result.status === BookingStatus.CANCELLED
      ) {
        setView("failed");
      } else if (attempts.current < ATTEMPTS) {
        setTimeout(() => void run(), INTERVAL_MS);
      } else {
        setView("pending");
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [bookingId, isAmend, mutateAsync]);

  const tripLink = (
    <TurboLink
      href={pathsConfig.trip(bookingId)}
      className={buttonVariants({ size: "lg" })}
    >
      {t("return.viewTrip")}
    </TurboLink>
  );

  if (view === "checking") {
    return (
      <div
        role="status"
        className="flex flex-col items-center gap-4 py-20 text-center"
      >
        <Spinner className="size-8" />
        <p className="type-body text-muted-foreground">
          {t("return.checking")}
        </p>
      </div>
    );
  }

  if (view === "confirmed" || view === "amended") {
    return (
      <EmptyState
        size="lg"
        icon={<LogoMark animated className="size-10" />}
        title={t(`return.${view}.title`)}
        description={t(`return.${view}.description`)}
        action={tripLink}
      />
    );
  }

  if (view === "failed") {
    return (
      <EmptyState
        size="lg"
        icon={<Icons.CircleX aria-hidden className="size-8" />}
        title={t("return.failed.title")}
        description={t("return.failed.description")}
        action={tripLink}
      />
    );
  }

  return (
    <EmptyState
      size="lg"
      icon={<Icons.Clock aria-hidden className="size-8" />}
      title={t("return.pending.title")}
      description={t("return.pending.description")}
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => {
              attempts.current = ATTEMPTS - 1;
              setView("checking");
              void mutateAsync(bookingId)
                .then((result) =>
                  setView(
                    result.status === BookingStatus.CONFIRMED &&
                      !result.hasPendingCharge
                      ? isAmend
                        ? "amended"
                        : "confirmed"
                      : result.status === BookingStatus.PENDING_PAYMENT ||
                          result.hasPendingCharge
                        ? "pending"
                        : "failed",
                  ),
                )
                .catch(() => setView("pending"));
            }}
          >
            {t("return.refresh")}
          </Button>
          <ResumePayment bookingId={bookingId} label={t("trip.payNow")} />
        </div>
      }
    />
  );
};
