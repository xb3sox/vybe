-- A profile photo that is replaced or removed is queued for deletion in the SAME
-- transaction as the change, through the existing upload_object_deletion outbox
-- (the uploads sweep deletes it from the bucket and retries on failure). Only the
-- user's own kit avatar key is queued (`avatars/<user id>/<uuid>.<ext>`, the shape
-- `isAvatarKey` accepts); provider photo URLs (Google, Apple) are left alone.
CREATE OR REPLACE FUNCTION "public"."queue_replaced_avatar"()
RETURNS TRIGGER AS $$
DECLARE
  old_key text;
BEGIN
  old_key := substring(OLD."image" from '/(avatars/[A-Za-z0-9_-]+/[0-9a-f-]{36}\.(?:png|jpe?g|webp|gif|avif))(?:[?#]|$)');
  IF old_key IS NOT NULL AND split_part(old_key, '/', 2) = OLD."id" THEN
    INSERT INTO "public"."upload_object_deletion" ("key") VALUES (old_key)
    ON CONFLICT ("key") DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "user_avatar_replaced_trigger"
AFTER UPDATE OF "image" ON "public"."user"
FOR EACH ROW
WHEN (OLD."image" IS DISTINCT FROM NEW."image")
EXECUTE FUNCTION "public"."queue_replaced_avatar"();
