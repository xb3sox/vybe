import { Cta, Paragraph, Rows, Title } from "./_components/blocks";
import { Frame } from "./_components/frame";
import { getEmailKit } from "./shared";

import type {
  CommonEmailProps,
  EmailVariables,
  VybeEmailTemplate,
} from "../../types";

type Props = EmailVariables[typeof VybeEmailTemplate.REFUND_ISSUED] &
  CommonEmailProps;

export const RefundIssued = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  const { t } = kit;
  const amount = kit.money(props.amountHalalas, props.currency);

  return (
    <Frame
      kit={kit}
      origin={props.origin}
      preview={t("refundIssued.preview", { amount, code: props.code })}
    >
      <Title>{t("refundIssued.title")}</Title>
      <Paragraph>{t("common.greeting", { name: props.name })}</Paragraph>
      <Paragraph>
        {t("refundIssued.body", { amount, code: props.code })}
      </Paragraph>
      <Rows
        rows={[
          { label: t("common.experience"), value: kit.title(props) },
          { label: t("common.reference"), value: props.code },
          { label: t("common.refund"), value: amount, strong: true },
        ]}
      />
      <Cta href={kit.link(props.origin, `/trips/${props.bookingId}`)}>
        {t("common.viewBooking")}
      </Cta>
    </Frame>
  );
};

RefundIssued.subject = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  return kit.t("refundIssued.subject", {
    amount: kit.money(props.amountHalalas, props.currency),
    title: kit.title(props),
  });
};

RefundIssued.PreviewProps = {
  origin: "http://localhost:3202",
  name: "Sara",
  bookingId: "bk_1",
  code: "VYB-7K2M9Q",
  titleAr: "غروب في الدرعية",
  titleEn: "Sunset in Diriyah",
  amountHalalas: 35840,
  currency: "SAR",
  locale: "ar",
};

export default RefundIssued;
