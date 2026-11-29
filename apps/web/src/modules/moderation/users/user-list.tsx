import { formatDate, formatNumber } from "@workspace/i18n";
import { UserRole } from "@workspace/shared/constants";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { TurboLink } from "~/modules/common/turbo-link";

import { DataTable, Td, Th, Tr } from "../components/data-table";
import { FilterForm } from "../components/filter-form";
import { Pagination } from "../components/pagination";
import { hrefWith } from "../lib/params";
import { RolePill, UserStatusPill } from "./pills";

import type { UsersPage } from "../lib/api";

interface UserListProps {
  readonly data: UsersPage;
  readonly q: string | undefined;
  readonly role: UserRole | undefined;
  readonly suspended: "true" | "false" | undefined;
}

export const UserList = async ({ data, q, role, suspended }: UserListProps) => {
  const { t, i18n } = await getTranslation({ ns: "moderation" });
  const locale = i18n.language;
  const base = pathsConfig.admin.users.index;

  return (
    <>
      <FilterForm
        action={base}
        labels={{ apply: t("common.apply"), reset: t("common.reset") }}
        fields={[
          {
            name: "q",
            label: t("common.search"),
            value: q,
            placeholder: t("users.searchPlaceholder"),
          },
          {
            name: "role",
            label: t("users.columns.role"),
            type: "select",
            value: role,
            options: [
              { value: "", label: t("common.all") },
              ...Object.values(UserRole).map((value) => ({
                value,
                label: t(`labels.role.${value}`),
              })),
            ],
          },
          {
            name: "suspended",
            label: t("users.columns.status"),
            type: "select",
            value: suspended,
            options: [
              { value: "", label: t("common.all") },
              { value: "false", label: t("users.status.active") },
              { value: "true", label: t("users.status.suspended") },
            ],
          },
        ]}
      />

      {data.items.length === 0 ? (
        <EmptyState
          title={t("users.empty.title")}
          description={t("users.empty.description")}
        />
      ) : (
        <DataTable caption={t("users.title")}>
          <thead>
            <tr>
              <Th sticky>{t("users.columns.name")}</Th>
              <Th>{t("users.columns.email")}</Th>
              <Th>{t("users.columns.role")}</Th>
              <Th>{t("users.columns.status")}</Th>
              <Th>{t("users.columns.joined")}</Th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => (
              <Tr key={item.id}>
                <Td sticky className="max-w-56 min-w-36">
                  <TurboLink
                    href={pathsConfig.admin.users.user(item.id)}
                    className="text-primary font-medium underline-offset-4 hover:underline"
                  >
                    {item.name}
                  </TurboLink>
                </Td>
                <Td dir="ltr" className="text-start">
                  {item.email}
                </Td>
                <Td>
                  <RolePill
                    role={item.role}
                    label={t(`labels.role.${item.role}`)}
                  />
                </Td>
                <Td>
                  <UserStatusPill
                    banned={Boolean(item.banned)}
                    deleted={Boolean(item.deletedAt)}
                    labels={{
                      active: t("users.status.active"),
                      suspended: t("users.status.suspended"),
                      deleted: t("users.status.deleted"),
                    }}
                  />
                </Td>
                <Td className="type-numeric whitespace-nowrap">
                  {formatDate(item.createdAt, { locale })}
                </Td>
              </Tr>
            ))}
          </tbody>
        </DataTable>
      )}

      <Pagination
        page={data.page}
        perPage={data.perPage}
        total={data.total}
        hrefFor={(page) => hrefWith(base, { q, role, suspended, page })}
        labels={{
          previous: t("common.previous"),
          next: t("common.next"),
          summary: t("common.pageSummary", {
            page: formatNumber(data.page, { locale }),
            pages: formatNumber(
              Math.max(1, Math.ceil(data.total / data.perPage)),
              { locale },
            ),
            total: formatNumber(data.total, { locale }),
          }),
        }}
      />
    </>
  );
};
