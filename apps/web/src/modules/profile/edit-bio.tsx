"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PROFILE_BIO_MAX } from "@workspace/api/lib/profile";
import { formatNumber, useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Label } from "@workspace/ui-web/label";
import { Spinner } from "@workspace/ui-web/spinner";
import { Textarea } from "@workspace/ui-web/textarea";
import { toast } from "@workspace/ui-web/toast";

import { pathsConfig } from "~/config/paths";
import {
  SettingsCard,
  SettingsCardContent,
  SettingsCardDescription,
  SettingsCardFooter,
  SettingsCardHeader,
  SettingsCardTitle,
} from "~/modules/common/layout/dashboard/settings-card";
import { TurboLink } from "~/modules/common/turbo-link";

import { profileMutations } from "./lib/api";

interface EditBioProps {
  readonly userId: string;
  readonly bio: string | null;
}

/** Public profile text in account settings. The display name has its own card above. */
export const EditBio = ({ userId, bio }: EditBioProps) => {
  const { t, i18n } = useTranslation("profile");
  const router = useRouter();
  const [value, setValue] = useState(bio ?? "");
  const number = (count: number) =>
    formatNumber(count, { locale: i18n.language });

  const save = useMutation({
    ...profileMutations.update,
    onSuccess: () => {
      toast.add({ type: "success", title: t("edit.saved") });
      router.refresh();
    },
  });

  return (
    <SettingsCard>
      <SettingsCardHeader>
        <SettingsCardTitle>{t("edit.title")}</SettingsCardTitle>
        <SettingsCardDescription>
          {t("edit.description")}
        </SettingsCardDescription>
      </SettingsCardHeader>
      <SettingsCardContent className="flex flex-col gap-2">
        <Label htmlFor="profile-bio">{t("edit.bio")}</Label>
        <Textarea
          id="profile-bio"
          value={value}
          rows={4}
          maxLength={PROFILE_BIO_MAX}
          placeholder={t("edit.bioPlaceholder")}
          onChange={(event) => setValue(event.target.value)}
        />
        <p className="type-caption text-muted-foreground flex justify-between gap-3">
          <span>{t("edit.bioHint", { max: number(PROFILE_BIO_MAX) })}</span>
          <span className="type-numeric" dir="ltr">
            {t("edit.counter", {
              count: number(Array.from(value).length),
              max: number(PROFILE_BIO_MAX),
            })}
          </span>
        </p>
      </SettingsCardContent>
      <SettingsCardFooter className="justify-between">
        <TurboLink
          href={pathsConfig.profile(userId)}
          className="type-small text-primary inline-flex min-h-11 items-center"
        >
          {t("edit.view")}
        </TurboLink>
        <Button
          className="min-h-11"
          disabled={save.isPending || value.trim() === (bio ?? "")}
          onClick={() => save.mutate({ bio: value.trim() })}
        >
          {save.isPending ? <Spinner className="size-4" /> : t("edit.save")}
        </Button>
      </SettingsCardFooter>
    </SettingsCard>
  );
};
