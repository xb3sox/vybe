import { formatDate, formatDateTime, formatMoney } from "@workspace/i18n";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { StatusBadge } from "~/modules/common/components/status-badge";
import { getUi } from "~/modules/common/components/ui.server";
import { TurboLink } from "~/modules/common/turbo-link";

import { DataTable, Td, Th, Tr } from "../components/data-table";
import { DetailList, Panel } from "../components/detail-list";
import { pick } from "../lib/format";
import { ReportStatusPill } from "../reports/pills";
import { RolePill, UserStatusPill } from "./pills";
import { UserActions } from "./user-actions";

import type { UserDetail as User } from "../lib/api";

type ReportRow = User["reportsFiled"][number];

const Reports = async ({
  rows,
  title,
}: {
  readonly rows: readonly ReportRow[];
  readonly title: string;
}) => {
  const { t, i18n } = await getTranslation({ ns: "moderation" });

  return (
    <Panel title={title}>
      {rows.length === 0 ? (
        <p className="type-small text-muted-foreground">
          {t("users.detail.none")}
        </p>
      ) : (
        <DataTable caption={title}>
          <thead>
            <tr>
              <Th sticky>{t("reports.columns.reason")}</Th>
              <Th>{t("reports.columns.target")}</Th>
              <Th>{t("reports.columns.status")}</Th>
              <Th>{t("reports.columns.date")}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Tr key={row.id}>
                <Td sticky>
                  <TurboLink
                    href={pathsConfig.admin.report(row.id)}
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    {row.reason}
                  </TurboLink>
                </Td>
                <Td>{t(`labels.target.${row.targetType}`)}</Td>
                <Td>
                  <ReportStatusPill
                    status={row.status}
                    label={t(`labels.reportStatus.${row.status}`)}
                  />
                </Td>
                <Td className="type-numeric whitespace-nowrap">
                  {formatDate(row.createdAt, { locale: i18n.language })}
                </Td>
              </Tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </Panel>
  );
};

/** One user with the context an admin needs: account, listings, bookings and reports. */
export const UserDetail = async ({
  user,
  isSelf,
}: {
  user: User;
  isSelf: boolean;
}) => {
  const { t, i18n } = await getTranslation({ ns: "moderation" });
  const ui = await getUi();
  const locale = i18n.language;

  return (
    <div className="flex flex-col gap-6">
      <Panel title={t("users.detail.account")}>
        <DetailList
          items={[
            {
              label: t("users.columns.email"),
              value: <bdi dir="ltr">{user.email}</bdi>,
            },
            {
              label: t("users.columns.role"),
              value: (
                <RolePill
                  role={user.role}
                  label={t(`labels.role.${user.role}`)}
                />
              ),
            },
            {
              label: t("users.columns.status"),
              value: (
                <UserStatusPill
                  banned={Boolean(user.banned)}
                  deleted={Boolean(user.deletedAt)}
                  labels={{
                    active: t("users.status.active"),
                    suspended: t("users.status.suspended"),
                    deleted: t("users.status.deleted"),
                  }}
                />
              ),
            },
            {
              label: t("users.detail.verified"),
              value: user.emailVerified ? t("common.yes") : t("common.no"),
            },
            { label: t("users.detail.city"), value: user.city },
            {
              label: t("users.detail.accountType"),
              value: t(`labels.accountType.${user.accountType}`),
            },
            {
              label: t("users.columns.joined"),
              value: formatDateTime(user.createdAt, { locale }),
            },
            {
              label: t("users.detail.sessions"),
              value: String(user.activeSessions),
            },
            { label: t("users.detail.suspendReason"), value: user.banReason },
            {
              label: t("users.detail.hostRevoked"),
              value: user.hostRevokedByAdmin ? t("common.yes") : null,
            },
            {
              label: t("users.hostVerification.label"),
              value: user.hostVerifiedAt
                ? t("users.hostVerification.since", {
                    date: formatDate(user.hostVerifiedAt, { locale }),
                  })
                : user.role === "HOST"
                  ? t("common.no")
                  : null,
            },
          ]}
        />
        <UserActions
          id={user.id}
          name={user.name}
          role={user.role}
          banned={Boolean(user.banned)}
          isSelf={isSelf}
          isDeleted={Boolean(user.deletedAt)}
          hostVerified={user.hostVerifiedAt !== null}
        />
      </Panel>

      <Panel title={t("users.detail.listings")}>
        {user.listings.length === 0 ? (
          <p className="type-small text-muted-foreground">
            {t("users.detail.none")}
          </p>
        ) : (
          <DataTable caption={t("users.detail.listings")}>
            <thead>
              <tr>
                <Th sticky>{t("listings.columns.listing")}</Th>
                <Th>{t("listings.columns.status")}</Th>
                <Th>{t("listings.detail.created")}</Th>
              </tr>
            </thead>
            <tbody>
              {user.listings.map((listing) => (
                <Tr key={listing.id}>
                  <Td sticky className="max-w-64">
                    <TurboLink
                      href={pathsConfig.admin.listing(listing.id)}
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      {pick(locale, listing.titleAr, listing.titleEn)}
                    </TurboLink>
                  </Td>
                  <Td>
                    <StatusBadge
                      ui={ui}
                      kind="listing"
                      status={listing.status}
                    />
                  </Td>
                  <Td className="type-numeric whitespace-nowrap">
                    {formatDate(listing.createdAt, { locale })}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </Panel>

      <Panel title={t("users.detail.bookings")}>
        {user.bookings.length === 0 ? (
          <p className="type-small text-muted-foreground">
            {t("users.detail.none")}
          </p>
        ) : (
          <DataTable caption={t("users.detail.bookings")}>
            <thead>
              <tr>
                <Th sticky>{t("users.detail.bookingCode")}</Th>
                <Th>{t("listings.columns.listing")}</Th>
                <Th>{t("listings.columns.status")}</Th>
                <Th>{t("users.detail.total")}</Th>
                <Th>{t("users.detail.startsAt")}</Th>
              </tr>
            </thead>
            <tbody>
              {user.bookings.map((booking) => (
                <Tr key={booking.id}>
                  <Td sticky className="type-numeric whitespace-nowrap">
                    <bdi dir="ltr">{booking.code}</bdi>
                  </Td>
                  <Td className="max-w-56">
                    {pick(locale, booking.titleAr, booking.titleEn)}
                  </Td>
                  <Td>
                    <StatusBadge
                      ui={ui}
                      kind="booking"
                      status={booking.status}
                    />
                  </Td>
                  <Td className="type-numeric whitespace-nowrap">
                    {formatMoney(booking.totalHalalas, {
                      locale,
                      currency: booking.currency,
                    })}
                  </Td>
                  <Td className="type-numeric whitespace-nowrap">
                    {formatDateTime(booking.startsAt, { locale })}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </Panel>

      <Reports
        rows={user.reportsAgainst}
        title={t("users.detail.reportsAgainst")}
      />
      <Reports
        rows={user.reportsFiled}
        title={t("users.detail.reportsFiled")}
      />
    </div>
  );
};
