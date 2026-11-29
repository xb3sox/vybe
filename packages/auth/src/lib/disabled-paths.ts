/**
 * Kit endpoints Vybe does not expose. The plugins stay installed (their
 * tables and client types are part of the kit); the endpoints are refused.
 */
export const DISABLED_PATH_PREFIXES = [
  "/sign-in/anonymous",
  "/sign-in/magic-link",
  "/magic-link",
  "/sign-in/email-otp",
  "/email-otp",
  "/one-tap",
  "/organization/create",
  /*
   * Hard deletion conflicts with financial history (bookings/payments are
   * ON DELETE RESTRICT). TODO(tombstone): replace with one atomic operation that
   * anonymizes the user, sets `deletedAt` and revokes every session.
   */
  "/delete-user",
  "/admin/remove-user",
  /* Admin suspensions go through the audited `/api/admin/users/:id/{ban,unban}`. */
  "/admin/ban-user",
  "/admin/unban-user",
  /*
   * The rest of the admin plugin's mutations write no `admin_audit_log` row, so they are
   * refused: roles, sessions and suspensions go through the audited `/api/moderation/*` and
   * `/api/admin/users/*` routes; password set, name edit, user creation and impersonation
   * have no audited replacement yet.
   */
  "/admin/set-role",
  "/admin/create-user",
  "/admin/update-user",
  "/admin/set-user-password",
  "/admin/revoke-user-session",
  "/admin/impersonate-user",
];
