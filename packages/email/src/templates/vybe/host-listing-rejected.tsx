import { Cta, Paragraph, Rows, Title } from "./_components/blocks";
import { Frame } from "./_components/frame";
import { getEmailKit } from "./shared";

import type {
  CommonEmailProps,
  EmailVariables,
  VybeEmailTemplate,
} from "../../types";

type Props = EmailVariables[typeof VybeEmailTemplate.HOST_LISTING_REJECTED] &
  CommonEmailProps;

export const HostListingRejected = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  const { t } = kit;
  const title = kit.title(props);

  return (
    <Frame
      kit={kit}
      origin={props.origin}
      preview={t("hostListingRejected.preview", { title })}
    >
      <Title>{t("hostListingRejected.title")}</Title>
      <Paragraph>{t("common.greeting", { name: props.name })}</Paragraph>
      <Paragraph>{t("hostListingRejected.body", { title })}</Paragraph>
      {props.reason ? (
        <Rows
          rows={[
            {
              label: t("hostListingRejected.reasonLabel"),
              value: props.reason,
            },
          ]}
        />
      ) : (
        <Paragraph>{t("hostListingRejected.noReason")}</Paragraph>
      )}
      <Paragraph>{t("hostListingRejected.next")}</Paragraph>
      <Cta href={kit.link(props.origin, "/host/listings")}>
        {t("hostListingRejected.cta")}
      </Cta>
    </Frame>
  );
};

HostListingRejected.subject = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  return kit.t("hostListingRejected.subject", { title: kit.title(props) });
};

HostListingRejected.PreviewProps = {
  origin: "http://localhost:3202",
  name: "Khalid",
  experienceId: "ex_1",
  titleAr: "غروب في الدرعية",
  titleEn: "Sunset in Diriyah",
  reason: "Add a clear meeting point and at least three photos.",
  locale: "ar",
};

export default HostListingRejected;
