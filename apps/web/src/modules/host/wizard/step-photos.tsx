"use client";

import Image from "next/image";
import { useRef, useState } from "react";

import {
  MAX_LISTING_PHOTOS,
  MAX_UPLOAD_BYTES,
  UPLOAD_ACCEPT,
} from "@workspace/api/lib/host";
import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";
import { Spinner } from "@workspace/ui-web/spinner";
import { toast } from "@workspace/ui-web/toast";

import { getExperienceImageUrl } from "~/modules/experiences/lib/links";

import { discardPhoto, uploadPhoto } from "../lib/api";
import { errorFor } from "./parts";

import type { StepProps } from "./parts";

const ACCEPTED = UPLOAD_ACCEPT.split(",");

interface PhotosStepProps extends StepProps {
  /** Keys this listing already holds on the server (removing those is a save, not a discard). */
  readonly savedKeys: string[];
}

/**
 * Photos go straight to the server, which checks the bytes, strips location
 * data and re-encodes them. The first photo is the cover.
 */
export const PhotosStep = (props: PhotosStepProps) => {
  const { fields, update, t } = props;
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const images = fields.images;
  const room = MAX_LISTING_PHOTOS - images.length;

  const handleFiles = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (inputRef.current) inputRef.current.value = "";
    if (files.length === 0) return;
    if (files.length > room) {
      toast.add({
        type: "error",
        title: t("wizard.photos.tooMany", { max: MAX_LISTING_PHOTOS }),
      });
    }

    const next = [...images];
    for (const file of files.slice(0, room)) {
      if (!ACCEPTED.includes(file.type)) {
        toast.add({ type: "error", title: t("error.uploadType") });
        continue;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        toast.add({ type: "error", title: t("error.uploadTooLarge") });
        continue;
      }
      setUploading((count) => count + 1);
      try {
        const { key } = await uploadPhoto(file, t("error.uploadFailed"));
        next.push(key);
        update({ images: [...next] });
      } catch (error) {
        toast.add({
          type: "error",
          title:
            error instanceof Error ? error.message : t("error.uploadFailed"),
        });
      } finally {
        setUploading((count) => count - 1);
      }
    }
  };

  const remove = (key: string) => {
    update({ images: images.filter((item) => item !== key) });
    if (!props.savedKeys.includes(key)) void discardPhoto(key);
  };
  const makeCover = (key: string) =>
    update({ images: [key, ...images.filter((item) => item !== key)] });

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h3 className="type-title text-foreground">
          {t("wizard.photos.title")}
        </h3>
        <p className="type-small text-muted-foreground text-pretty">
          {t("wizard.photos.hint", { max: MAX_LISTING_PHOTOS })}
        </p>
      </div>

      {images.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {images.map((key, index) => (
            <li
              key={key}
              className="bg-secondary relative aspect-4/3 overflow-hidden rounded-xl border"
            >
              <Image
                src={getExperienceImageUrl(key)}
                alt={t("wizard.photos.alt", { index: index + 1 })}
                fill
                sizes="(min-width: 1024px) 240px, 45vw"
                className="object-cover"
              />
              {index === 0 && (
                <span className="type-caption bg-background/90 text-foreground absolute start-2 top-2 rounded-full px-2.5 py-1 font-medium">
                  {t("wizard.photos.cover")}
                </span>
              )}
              <div className="absolute inset-x-2 bottom-2 flex justify-between gap-2">
                {index > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11"
                    onClick={() => makeCover(key)}
                  >
                    {t("wizard.photos.makeCover")}
                  </Button>
                ) : (
                  <span />
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="icon-lg"
                  aria-label={t("wizard.photos.remove", { index: index + 1 })}
                  onClick={() => remove(key)}
                >
                  <Icons.Trash aria-hidden />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <input
        ref={inputRef}
        id="listing-photos"
        type="file"
        accept={UPLOAD_ACCEPT}
        multiple
        className="sr-only"
        onChange={(event) => void handleFiles(event.target.files)}
      />
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="min-h-14 w-full border-dashed"
        disabled={room <= 0 || uploading > 0}
        onClick={() => inputRef.current?.click()}
      >
        {uploading > 0 ? (
          <>
            <Spinner className="size-4" />
            {t("wizard.photos.uploading")}
          </>
        ) : (
          <>
            <Icons.ImageIcon aria-hidden />
            {room > 0
              ? t("wizard.photos.add")
              : t("wizard.photos.full", { max: MAX_LISTING_PHOTOS })}
          </>
        )}
      </Button>
      {errorFor(props, "images") && (
        <p role="alert" className="type-small text-destructive">
          {errorFor(props, "images")}
        </p>
      )}
      <p className="type-caption text-muted-foreground">
        {t("wizard.photos.rules")}
      </p>
    </div>
  );
};
