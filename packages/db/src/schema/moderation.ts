import { relations, sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
} from "drizzle-orm/pg-core";

import {
  enumValues,
  ReportStatus,
  ReportTargetType,
  UploadStatus,
} from "@workspace/shared/constants";

import { createdAt, pk, tstz } from "./_shared";
import { user } from "./auth";

export const reportTargetTypeEnum = pgEnum(
  "report_target_type",
  enumValues(ReportTargetType),
);
export const reportStatusEnum = pgEnum(
  "report_status",
  enumValues(ReportStatus),
);
export const uploadStatusEnum = pgEnum(
  "upload_status",
  enumValues(UploadStatus),
);

export const report = pgTable(
  "report",
  {
    id: pk(),
    reporterId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    targetType: reportTargetTypeEnum().notNull(),
    targetId: text().notNull(),
    reason: text().notNull(),
    details: text(),
    status: reportStatusEnum().notNull().default(ReportStatus.OPEN),
    /* Resolution trail: snapshot, no FK, so it survives admin account deletion. */
    resolvedById: text(),
    resolvedByName: text(),
    resolvedAt: tstz(),
    resolutionNote: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index("report_status_created_idx").on(t.status, t.createdAt),
    index("report_target_status_idx").on(t.targetType, t.targetId, t.status),
    index("report_reporter_status_idx").on(t.reporterId, t.status),
  ],
);

/**
 * Every admin mutation writes one row here IN THE SAME TRANSACTION.
 * No FK on the actor: the trail must outlive the account.
 */
export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: pk(),
    actorId: text().notNull(),
    actorName: text().notNull(),
    /** e.g. "experience.approve", "payout.settle", "user.suspend". */
    action: text().notNull(),
    targetType: text().notNull(),
    targetId: text().notNull(),
    metadata: jsonb()
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    ipAddress: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index("admin_audit_log_actor_created_idx").on(t.actorId, t.createdAt),
    index("admin_audit_log_target_idx").on(t.targetType, t.targetId),
    index("admin_audit_log_created_idx").on(t.createdAt),
  ],
);

/** Object-storage upload with an owner and an attachment state. */
export const upload = pgTable(
  "upload",
  {
    id: pk(),
    ownerId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Object-storage key (never a remote URL). */
    key: text().notNull().unique(),
    contentType: text().notNull(),
    sizeBytes: bigint({ mode: "number" }).notNull(),
    width: integer(),
    height: integer(),
    status: uploadStatusEnum().notNull().default(UploadStatus.PENDING),
    /** What references it once ATTACHED, e.g. ("experience", id). */
    attachedToType: text(),
    attachedToId: text(),
    attachedAt: tstz(),
    createdAt: createdAt(),
  },
  (t) => [
    check("upload_size_non_negative", sql`${t.sizeBytes} >= 0`),
    index("upload_owner_status_idx").on(t.ownerId, t.status),
    /* Orphan cleanup scans PENDING rows by age. */
    index("upload_status_created_idx").on(t.status, t.createdAt),
    index("upload_attached_idx").on(t.attachedToType, t.attachedToId),
  ],
);

export const reportRelations = relations(report, ({ one }) => ({
  reporter: one(user, { fields: [report.reporterId], references: [user.id] }),
}));

export const uploadRelations = relations(upload, ({ one }) => ({
  owner: one(user, { fields: [upload.ownerId], references: [user.id] }),
}));

export type Report = typeof report.$inferSelect;
export type NewReport = typeof report.$inferInsert;
export type AdminAuditLog = typeof adminAuditLog.$inferSelect;
export type NewAdminAuditLog = typeof adminAuditLog.$inferInsert;
export type Upload = typeof upload.$inferSelect;
export type NewUpload = typeof upload.$inferInsert;
