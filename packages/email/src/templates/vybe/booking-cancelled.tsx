import { Cta, Paragraph, Rows, Title } from "./_components/blocks";
import { Frame } from "./_components/frame";
import { bookingPreview } from "./booking-confirmed";
import { getEmailKit } from "./shared";

import type {
  CommonEmailProps,
  EmailVariables,
  VybeEmailTemplate,
} from "../../types";

type Props = EmailVariables[typeof VybeEmailTemplate.BOOKING_CANCELLED] &
  CommonEmailProps;

export const BookingCancelled = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  const { t } = kit;
  const body =
    props.cancelledBy === "GUEST"
      ? t("bookingCancelled.bodyGuest", { code: props.code })
      : props.cancelledBy === "HOST"
        ? t("bookingCancelled.bodyHost", { code: props.code })
        : t("bookingCancelled.bodyOther", { code: props.code });

  return (
    <Frame
      kit={kit}
      origin={props.origin}
      preview={t("bookingCancelled.preview", { code: props.code })}
    >
      <Title>{t("bookingCancelled.title")}</Title>
      <Paragraph>{t("common.greeting", { name: props.name })}</Paragraph>
      <Paragraph>{body}</Paragraph>
      <Rows
        rows={[
          { label: t("common.experience"), value: kit.title(props) },
          {
            label: t("common.dateTime"),
            value: kit.when(props.startsAt, props.timezone),
          },
          { label: t("common.reference"), value: props.code },
          ...(props.refundHalalas > 0
            ? [
                {
                  label: t("common.refund"),
                  value: kit.money(props.refundHalalas, props.currency),
                  strong: true,
                },
              ]
            : []),
        ]}
      />
      <Paragraph>
        {props.refundHalalas > 0
          ? t("bookingCancelled.refund", {
              amount: kit.money(props.refundHalalas, props.currency),
            })
          : t("bookingCancelled.noRefund")}
      </Paragraph>
      <Cta href={kit.link(props.origin, `/trips/${props.bookingId}`)}>
        {t("common.viewBooking")}
      </Cta>
    </Frame>
  );
};

BookingCancelled.subject = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  return kit.t("bookingCancelled.subject", { title: kit.title(props) });
};

BookingCancelled.PreviewProps = {
  ...bookingPreview,
  refundHalalas: 35840,
  cancelledBy: "GUEST",
  locale: "ar",
};

export default BookingCancelled;
