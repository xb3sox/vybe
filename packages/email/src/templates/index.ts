import { render } from "@react-email/render";

import { EmailTemplate } from "../types";
import { ChangeEmail } from "./auth/change-email";
import { ConfirmEmail } from "./auth/confirm-email";
import { DeleteAccount } from "./auth/delete-account";
import { MagicLink } from "./auth/magic-link";
import { OrganizationInvitation } from "./auth/organization-invitation";
import { ResetPassword } from "./auth/reset-password";
import { SignInOtp } from "./auth/sign-in-otp";
import { ContactForm } from "./contact-form";
import { BookingAmended } from "./vybe/booking-amended";
import { BookingCancelled } from "./vybe/booking-cancelled";
import { BookingConfirmed } from "./vybe/booking-confirmed";
import { BookingReminder } from "./vybe/booking-reminder";
import { HostBookingCancelled } from "./vybe/host-booking-cancelled";
import { HostListingApproved } from "./vybe/host-listing-approved";
import { HostListingRejected } from "./vybe/host-listing-rejected";
import { HostNewBooking } from "./vybe/host-new-booking";
import { HostPayoutPaid } from "./vybe/host-payout-paid";
import { RefundIssued } from "./vybe/refund-issued";
import { ReviewRequest } from "./vybe/review-request";
import { Welcome } from "./vybe/welcome";

import type { CommonEmailProps, EmailVariables } from "../types";

interface EmailTemplateComponent<T extends EmailTemplate> {
  (
    props: EmailVariables[T] & CommonEmailProps,
  ): Promise<React.ReactElement> | React.ReactElement;
  subject:
    | ((
        props: EmailVariables[T] & CommonEmailProps,
      ) => Promise<string> | string)
    | string;
}

export const templates: {
  [K in EmailTemplate]: EmailTemplateComponent<K>;
} = {
  [EmailTemplate.RESET_PASSWORD]: ResetPassword,
  [EmailTemplate.MAGIC_LINK]: MagicLink,
  [EmailTemplate.SIGN_IN_OTP]: SignInOtp,
  [EmailTemplate.CONFIRM_EMAIL]: ConfirmEmail,
  [EmailTemplate.DELETE_ACCOUNT]: DeleteAccount,
  [EmailTemplate.CHANGE_EMAIL]: ChangeEmail,
  [EmailTemplate.ORGANIZATION_INVITATION]: OrganizationInvitation,
  [EmailTemplate.CONTACT_FORM]: ContactForm,
  [EmailTemplate.BOOKING_CONFIRMED]: BookingConfirmed,
  [EmailTemplate.BOOKING_CANCELLED]: BookingCancelled,
  [EmailTemplate.REFUND_ISSUED]: RefundIssued,
  [EmailTemplate.BOOKING_AMENDED]: BookingAmended,
  [EmailTemplate.BOOKING_REMINDER]: BookingReminder,
  [EmailTemplate.REVIEW_REQUEST]: ReviewRequest,
  [EmailTemplate.HOST_NEW_BOOKING]: HostNewBooking,
  [EmailTemplate.HOST_BOOKING_CANCELLED]: HostBookingCancelled,
  [EmailTemplate.HOST_LISTING_APPROVED]: HostListingApproved,
  [EmailTemplate.HOST_LISTING_REJECTED]: HostListingRejected,
  [EmailTemplate.HOST_PAYOUT_PAID]: HostPayoutPaid,
  [EmailTemplate.WELCOME]: Welcome,
} as const;

export const getTemplate = async <T extends EmailTemplate>({
  id,
  locale,
  variables,
}: {
  id: T;
  variables: EmailVariables[T];
  locale?: string;
}) => {
  const template = templates[id];
  const subject =
    typeof template.subject === "function"
      ? await template.subject({ ...variables, locale })
      : template.subject;
  const email = await template({ ...variables, locale });

  const html = await render(email);
  const text = await render(email, { plainText: true });

  return { html, text, subject };
};
