import { Cta, Paragraph, Rows, Title } from "./_components/blocks";
import { Frame } from "./_components/frame";
import { bookingPreview } from "./booking-confirmed";
import { getEmailKit } from "./shared";

import type {
  CommonEmailProps,
  EmailVariables,
  VybeEmailTemplate,
} from "../../types";

type Props = EmailVariables[typeof VybeEmailTemplate.HOST_BOOKING_CANCELLED] &
  CommonEmailProps;

export const HostBookingCancelled = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  const { t } = kit;
  const values = { guest: props.guestName, code: props.code };

  return (
    <Frame
      kit={kit}
      origin={props.origin}
      preview={t("hostBookingCancelled.preview", values)}
    >
      <Title>{t("hostBookingCancelled.title")}</Title>
      <Paragraph>{t("common.greeting", { name: props.name })}</Paragraph>
      <Paragraph>{t("hostBookingCancelled.body", values)}</Paragraph>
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
      <Cta href={kit.link(props.origin, "/host/bookings")}>
        {t("hostBookingCancelled.cta")}
      </Cta>
    </Frame>
  );
};

HostBookingCancelled.subject = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  return kit.t("hostBookingCancelled.subject", {
    title: kit.title(props),
    code: props.code,
  });
};

HostBookingCancelled.PreviewProps = {
  ...bookingPreview,
  guestName: "Sara",
  locale: "ar",
};

export default HostBookingCancelled;
