import { Cta, Paragraph, Title } from "./_components/blocks";
import { Frame } from "./_components/frame";
import { getEmailKit } from "./shared";

import type {
  CommonEmailProps,
  EmailVariables,
  VybeEmailTemplate,
} from "../../types";

type Props = EmailVariables[typeof VybeEmailTemplate.HOST_PAYOUT_PAID] &
  CommonEmailProps;

export const HostPayoutPaid = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  const { t } = kit;
  const amount = kit.money(props.amountHalalas, props.currency);

  return (
    <Frame
      kit={kit}
      origin={props.origin}
      preview={t("hostPayoutPaid.preview", { amount })}
    >
      <Title>{t("hostPayoutPaid.title")}</Title>
      <Paragraph>{t("common.greeting", { name: props.name })}</Paragraph>
      <Paragraph>{t("hostPayoutPaid.body", { amount })}</Paragraph>
      <Cta href={kit.link(props.origin, "/host/earnings")}>
        {t("hostPayoutPaid.cta")}
      </Cta>
    </Frame>
  );
};

HostPayoutPaid.subject = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  return kit.t("hostPayoutPaid.subject", {
    amount: kit.money(props.amountHalalas, props.currency),
  });
};

HostPayoutPaid.PreviewProps = {
  origin: "http://localhost:3202",
  name: "Khalid",
  amountHalalas: 250000,
  currency: "SAR",
  locale: "ar",
};

export default HostPayoutPaid;
