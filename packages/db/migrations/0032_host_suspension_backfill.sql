-- Data only (closeout A1/A2). Hosts suspended, deleted or demoted before the rule existed
-- keep live listings: pause and flag them exactly as `syncHostListings` would, so a later
-- unban or re-promotion restores them. Listings paused, rejected or archived for other
-- reasons are not touched.
UPDATE "experience" AS e
SET "status" = 'PAUSED', "paused_by_suspension" = true, "version" = e."version" + 1
FROM "user" AS u
WHERE u."id" = e."host_id"
	AND e."status" = 'APPROVED'
	AND e."suspended_by_admin" = false
	AND (u."banned" IS TRUE OR u."deleted_at" IS NOT NULL OR u."role" NOT IN ('HOST', 'ADMIN'));
