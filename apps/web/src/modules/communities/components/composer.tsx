"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { POST_MAX } from "@workspace/api/lib/communities";
import { formatNumber, useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Label } from "@workspace/ui-web/label";
import { Spinner } from "@workspace/ui-web/spinner";
import { Textarea } from "@workspace/ui-web/textarea";
import { toast } from "@workspace/ui-web/toast";

import { communityMutations } from "../lib/api";
import { useSignIn } from "../lib/use-sign-in";

interface ComposerProps {
  readonly slug: string;
  readonly isMember: boolean;
  readonly locale: string;
}

/** Write a post. Members get the box; visitors get one clear next step. */
export const Composer = ({ slug, isMember, locale }: ComposerProps) => {
  const { t } = useTranslation("communities");
  const router = useRouter();
  const { requireSignIn, isSignedIn } = useSignIn();
  const [body, setBody] = useState("");

  const post = useMutation({
    ...communityMutations.createPost,
    onSuccess: () => {
      setBody("");
      toast.add({ type: "success", title: t("posts.composer.posted") });
      router.refresh();
    },
  });

  if (!isMember) {
    return (
      <div className="bg-accent/50 type-body flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3">
        <p className="text-foreground">
          {isSignedIn
            ? t("posts.composer.joinFirst")
            : t("posts.composer.signIn")}
        </p>
        {!isSignedIn && (
          <Button
            variant="outline"
            className="h-11 rounded-full px-5"
            onClick={() => requireSignIn()}
          >
            {t("detail.signInToJoin")}
          </Button>
        )}
      </div>
    );
  }

  const trimmed = body.trim();

  return (
    <form
      className="bg-card flex flex-col gap-3 rounded-xl border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmed.length >= 2) post.mutate({ slug, body });
      }}
    >
      <Label htmlFor="community-composer" className="sr-only">
        {t("posts.composer.label")}
      </Label>
      <Textarea
        id="community-composer"
        dir="auto"
        value={body}
        rows={3}
        maxLength={POST_MAX}
        placeholder={t("posts.composer.placeholder")}
        onChange={(event) => setBody(event.target.value)}
        className="min-h-24 text-base"
      />
      <div className="flex items-center justify-between gap-3">
        <p className="type-caption type-numeric text-muted-foreground">
          {t("posts.composer.counter", {
            used: formatNumber(body.length, { locale }),
            max: formatNumber(POST_MAX, { locale }),
          })}
        </p>
        <Button
          type="submit"
          className="h-11 rounded-full px-6"
          disabled={post.isPending || trimmed.length < 2}
        >
          {post.isPending && <Spinner className="size-4" />}
          {t("posts.composer.submit")}
        </Button>
      </div>
    </form>
  );
};
