import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getSession } from "~/lib/auth/server";
import { getTranslation } from "~/lib/i18n";
import {
  PageContainer,
  PageHeader,
} from "~/modules/common/components/headings";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

import { ContactForm } from "./contact-form";

/** The form, with the faster routes (help centre, Report button, emergencies) beside it. */
export const ContactView = async ({ locale }: { readonly locale: string }) => {
  const [{ t }, session] = await Promise.all([
    getTranslation({ ns: "pages", locale }),
    getSession(),
  ]);
  const user = session?.user;

  return (
    <PageContainer>
      <PageHeader title={t("contact.title")} description={t("contact.intro")} />
      <div className="grid items-start gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <ContactForm
          defaults={user ? { name: user.name, email: user.email } : undefined}
        />
        <aside className="divide-border flex flex-col divide-y">
          <div className="flex flex-col gap-2 pb-6">
            <h2 className="type-title text-foreground">
              {t("contact.aside.helpTitle")}
            </h2>
            <p className="type-body text-muted-foreground text-pretty">
              {t("contact.aside.helpBody")}
            </p>
            <TurboLink
              href={localePath(locale, pathsConfig.marketing.help)}
              className="type-body text-primary inline-flex min-h-11 w-fit items-center gap-1.5 font-medium underline-offset-4 hover:underline"
            >
              {t("contact.aside.helpLink")}
              <Icons.ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
            </TurboLink>
          </div>
          <div className="flex flex-col gap-2 py-6">
            <h2 className="type-title text-foreground">
              {t("contact.aside.reportTitle")}
            </h2>
            <p className="type-body text-muted-foreground text-pretty">
              {t("contact.aside.reportBody")}
            </p>
          </div>
          <div className="flex flex-col gap-2 pt-6">
            <h2 className="type-title text-foreground">
              {t("contact.aside.safetyTitle")}
            </h2>
            <p className="type-body text-muted-foreground text-pretty">
              {t("contact.aside.safetyBody")}
            </p>
          </div>
        </aside>
      </div>
    </PageContainer>
  );
};
