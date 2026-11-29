import { useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

/**
 * Hard deletion is disabled: bookings and payments keep the user row
 * (ON DELETE RESTRICT). TODO(tombstone): wire this to an audited server
 * mutation that anonymizes the user, sets `deletedAt` and revokes sessions.
 */
export const Delete = () => {
  const { t } = useTranslation("admin");

  return (
    <Button variant="destructive" disabled>
      <Icons.Trash />
      {t("users.user.delete.unavailable")}
    </Button>
  );
};
