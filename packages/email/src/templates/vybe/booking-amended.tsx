import { Cta, Paragraph, Rows, Title } from "./_components/blocks";
import { Frame } from "./_components/frame";
import { bookingPreview } from "./booking-confirmed";
import { getEmailKit, receiptRows } from "./shared";

import type {
  CommonEmailProps,
  EmailVariables,
  VybeEmailTemplate,
} from "../../types";

type Props = EmailVariables[typeof VybeEmailTemplate.BOOKING_AMENDED] &
  CommonEmailProps;

export const BookingAmended = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  const { t } = kit;

  return (
    <Frame
      kit={kit}
      origin={props.origin}
      preview={t("bookingAmended.preview", { code: props.code })}
    >
      <Title>{t("bookingAmended.title")}</Title>
      <Paragraph>{t("common.greeting", { name: props.name })}</Paragraph>
      <Paragraph>{t("bookingAmended.body", { code: props.code })}</Paragraph>
      <Rows
        rows={[
          { label: t("common.experience"), value: kit.title(props) },
          {
            label: t("common.dateTime"),
            value: kit.when(props.startsAt, props.timezone),
          },
          { label: t("common.guests"), value: String(props.guests) },
          { label: t("common.reference"), value: props.code },
        ]}
      />
      <Rows rows={receiptRows(kit, props)} />
      {props.refundHalalas > 0 ? (
        <Paragraph>
          {t("bookingAmended.refund", {
            amount: kit.money(props.refundHalalas, props.currency),
          })}
        </Paragraph>
      ) : null}
      <Cta href={kit.link(props.origin, `/trips/${props.bookingId}`)}>
        {t("common.viewBooking")}
      </Cta>
    </Frame>
  );
};

BookingAmended.subject = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  return kit.t("bookingAmended.subject", { title: kit.title(props) });
};

BookingAmended.PreviewProps = {
  ...bookingPreview,
  refundHalalas: 17920,
  locale: "ar",
};

export default BookingAmended;
