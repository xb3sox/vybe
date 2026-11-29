import { Cta, Paragraph, Title } from "./_components/blocks";
import { Frame } from "./_components/frame";
import { getEmailKit } from "./shared";

import type {
  CommonEmailProps,
  EmailVariables,
  VybeEmailTemplate,
} from "../../types";

type Props = EmailVariables[typeof VybeEmailTemplate.REVIEW_REQUEST] &
  CommonEmailProps;

export const ReviewRequest = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  const { t } = kit;

  return (
    <Frame kit={kit} origin={props.origin} preview={t("reviewRequest.preview")}>
      <Title>{t("reviewRequest.title")}</Title>
      <Paragraph>{t("common.greeting", { name: props.name })}</Paragraph>
      <Paragraph>
        {t("reviewRequest.body", { title: kit.title(props) })}
      </Paragraph>
      <Cta href={kit.link(props.origin, `/trips/${props.bookingId}#review`)}>
        {t("reviewRequest.cta")}
      </Cta>
    </Frame>
  );
};

ReviewRequest.subject = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  return kit.t("reviewRequest.subject", { title: kit.title(props) });
};

ReviewRequest.PreviewProps = {
  origin: "http://localhost:3202",
  name: "Sara",
  bookingId: "bk_1",
  titleAr: "غروب في الدرعية",
  titleEn: "Sunset in Diriyah",
  locale: "ar",
};

export default ReviewRequest;
