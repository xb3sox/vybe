import { Cta, Paragraph, Title } from "./_components/blocks";
import { Frame } from "./_components/frame";
import { getEmailKit } from "./shared";

import type {
  CommonEmailProps,
  EmailVariables,
  VybeEmailTemplate,
} from "../../types";

type Props = EmailVariables[typeof VybeEmailTemplate.WELCOME] &
  CommonEmailProps;

export const Welcome = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  const { t } = kit;

  return (
    <Frame kit={kit} origin={props.origin} preview={t("welcome.preview")}>
      <Title>{t("welcome.title")}</Title>
      <Paragraph>{t("common.greeting", { name: props.name })}</Paragraph>
      <Paragraph>{t("welcome.body")}</Paragraph>
      <Cta href={kit.link(props.origin, "/experiences")}>
        {t("welcome.cta")}
      </Cta>
    </Frame>
  );
};

Welcome.subject = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  return kit.t("welcome.subject");
};

Welcome.PreviewProps = {
  origin: "http://localhost:3202",
  name: "Sara",
  locale: "ar",
};

export default Welcome;
