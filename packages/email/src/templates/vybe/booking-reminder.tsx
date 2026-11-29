import { Cta, Paragraph, Rows, TextLink, Title } from "./_components/blocks";
import { Frame } from "./_components/frame";
import { bookingPreview } from "./booking-confirmed";
import { calendarUrl, getEmailKit } from "./shared";

import type {
  CommonEmailProps,
  EmailVariables,
  VybeEmailTemplate,
} from "../../types";

type Props = EmailVariables[typeof VybeEmailTemplate.BOOKING_REMINDER] &
  CommonEmailProps;

export const BookingReminder = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  const { t } = kit;
  const place = kit.meetingPoint(props);
  const time = kit.time(props.startsAt, props.timezone);
  const when = kit.when(props.startsAt, props.timezone);
  const tripUrl = kit.link(props.origin, `/trips/${props.bookingId}`);
  const title = kit.title(props);

  return (
    <Frame
      kit={kit}
      origin={props.origin}
      preview={
        place
          ? t("bookingReminder.preview", { title, time, place })
          : t("bookingReminder.previewNoPlace", { title, time })
      }
    >
      <Title>{t("bookingReminder.title")}</Title>
      <Paragraph>{t("common.greeting", { name: props.name })}</Paragraph>
      <Paragraph>{t("bookingReminder.body", { title, date: when })}</Paragraph>
      <Rows
        rows={[
          { label: t("common.dateTime"), value: when },
          { label: t("common.guests"), value: String(props.guests) },
          ...(place
            ? [{ label: t("common.meetingPoint"), value: place }]
            : []),
          { label: t("common.reference"), value: props.code },
        ]}
      />
      {place ? <Paragraph>{t("bookingReminder.meetingNote")}</Paragraph> : null}
      <Cta href={tripUrl}>{t("common.viewBooking")}</Cta>
      <Paragraph muted>
        <TextLink href={calendarUrl(kit, props, tripUrl)}>
          {t("common.addToCalendar")}
        </TextLink>
      </Paragraph>
    </Frame>
  );
};

BookingReminder.subject = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  return kit.t("bookingReminder.subject", {
    title: kit.title(props),
    time: kit.time(props.startsAt, props.timezone),
  });
};

BookingReminder.PreviewProps = { ...bookingPreview, locale: "ar" };

export default BookingReminder;
