import { Cta, Paragraph, Rows, Title } from "./_components/blocks";
import { Frame } from "./_components/frame";
import { bookingPreview } from "./booking-confirmed";
import { getEmailKit } from "./shared";

import type {
  CommonEmailProps,
  EmailVariables,
  VybeEmailTemplate,
} from "../../types";

type Props = EmailVariables[typeof VybeEmailTemplate.HOST_NEW_BOOKING] &
  CommonEmailProps;

export const HostNewBooking = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  const { t } = kit;
  const title = kit.title(props);
  const when = kit.when(props.startsAt, props.timezone);

  return (
    <Frame
      kit={kit}
      origin={props.origin}
      preview={t("hostNewBooking.preview", {
        guest: props.guestName,
        title,
        date: when,
      })}
    >
      <Title>{t("hostNewBooking.title")}</Title>
      <Paragraph>{t("common.greeting", { name: props.name })}</Paragraph>
      <Paragraph>
        {t("hostNewBooking.body", { guest: props.guestName, title })}
      </Paragraph>
      <Rows
        rows={[
          { label: t("common.dateTime"), value: when },
          { label: t("common.guests"), value: String(props.guests) },
          { label: t("common.reference"), value: props.code },
        ]}
      />
      <Cta href={kit.link(props.origin, "/host/bookings")}>
        {t("hostNewBooking.cta")}
      </Cta>
    </Frame>
  );
};

HostNewBooking.subject = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  return kit.t("hostNewBooking.subject", {
    title: kit.title(props),
    code: props.code,
  });
};

HostNewBooking.PreviewProps = {
  ...bookingPreview,
  guestName: "Sara",
  locale: "ar",
};

export default HostNewBooking;
