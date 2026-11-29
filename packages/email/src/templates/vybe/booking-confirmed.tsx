import { Frame } from "./_components/frame";
import { Cta, Paragraph, Rows, TextLink, Title } from "./_components/blocks";
import { calendarUrl, getEmailKit, receiptRows } from "./shared";

import type { CommonEmailProps, EmailVariables } from "../../types";
import type { VybeEmailTemplate } from "../../types";

type Props = EmailVariables[typeof VybeEmailTemplate.BOOKING_CONFIRMED] &
  CommonEmailProps;

export const BookingConfirmed = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  const { t } = kit;
  const place = kit.meetingPoint(props);
  const tripUrl = kit.link(props.origin, `/trips/${props.bookingId}`);

  return (
    <Frame
      kit={kit}
      origin={props.origin}
      preview={t("bookingConfirmed.preview", {
        title: kit.title(props),
        date: kit.when(props.startsAt, props.timezone),
        code: props.code,
      })}
    >
      <Title>{t("bookingConfirmed.title")}</Title>
      <Paragraph>{t("common.greeting", { name: props.name })}</Paragraph>
      <Paragraph>{t("bookingConfirmed.body")}</Paragraph>
      <Rows
        rows={[
          { label: t("common.experience"), value: kit.title(props) },
          {
            label: t("common.dateTime"),
            value: kit.when(props.startsAt, props.timezone),
          },
          { label: t("common.guests"), value: String(props.guests) },
          ...(place
            ? [{ label: t("common.meetingPoint"), value: place }]
            : []),
          { label: t("common.reference"), value: props.code },
        ]}
      />
      {place ? <Paragraph>{t("bookingConfirmed.meetingNote")}</Paragraph> : null}
      <Rows rows={receiptRows(kit, props)} />
      <Cta href={tripUrl}>{t("common.viewBooking")}</Cta>
      <Paragraph muted>
        <TextLink href={calendarUrl(kit, props, tripUrl)}>
          {t("common.addToCalendar")}
        </TextLink>
      </Paragraph>
      <Paragraph muted>{t("bookingConfirmed.policy")}</Paragraph>
    </Frame>
  );
};

BookingConfirmed.subject = async (props: Props) => {
  const kit = await getEmailKit(props.locale);
  return kit.t("bookingConfirmed.subject", {
    title: kit.title(props),
    code: props.code,
  });
};

export const bookingPreview = {
  origin: "http://localhost:3202",
  name: "Sara",
  bookingId: "bk_1",
  code: "VYB-7K2M9Q",
  titleAr: "غروب في الدرعية",
  titleEn: "Sunset in Diriyah",
  startsAt: "2027-03-12T17:00:00.000Z",
  endsAt: "2027-03-12T19:00:00.000Z",
  timezone: "Asia/Riyadh",
  guests: 2,
  subtotalHalalas: 32000,
  serviceFeeHalalas: 3840,
  vatHalalas: 4676,
  totalHalalas: 35840,
  currency: "SAR",
  meetingPointAr: "بوابة بجيري، الدرعية",
  meetingPointEn: "Bujairi Gate, Diriyah",
};

BookingConfirmed.PreviewProps = { ...bookingPreview, locale: "ar" };

export default BookingConfirmed;
