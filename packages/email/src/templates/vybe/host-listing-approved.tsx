import { Cta, Paragraph, Title } from "./_components/blocks";
import { Frame } from "./_components/frame";
import { getEmailKit } from "./shared";

import type {
  CommonEmailProps,
  EmailVariables,
  VybeEmailTemplate,
} from "../../types";

type Props = EmailVariables[typeof VybeEmailTemplate.HOST_LISTING_APPROVED] &
  CommonEmailProps;

export const HostListingApproved = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  const { t } = kit;
  const title = kit.title(props);

  return (
    <Frame
      kit={kit}
      origin={props.origin}
      preview={t("hostListingApproved.preview", { title })}
    >
      <Title>{t("hostListingApproved.title")}</Title>
      <Paragraph>{t("common.greeting", { name: props.name })}</Paragraph>
      <Paragraph>{t("hostListingApproved.body", { title })}</Paragraph>
      <Cta href={kit.link(props.origin, "/host/listings")}>
        {t("hostListingApproved.cta")}
      </Cta>
    </Frame>
  );
};

HostListingApproved.subject = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  return kit.t("hostListingApproved.subject", { title: kit.title(props) });
};

HostListingApproved.PreviewProps = {
  origin: "http://localhost:3202",
  name: "Khalid",
  experienceId: "ex_1",
  titleAr: "غروب في الدرعية",
  titleEn: "Sunset in Diriyah",
  locale: "ar",
};

export default HostListingApproved;
