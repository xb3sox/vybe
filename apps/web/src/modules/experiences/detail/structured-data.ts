import { HALALAS_PER_UNIT } from "@workspace/shared/constants";

import { appConfig } from "~/config/app";
import { pathsConfig } from "~/config/paths";

import { absoluteUrl, getExperienceImageUrl, localePath } from "../lib/links";

import type { ExperienceDetailDto } from "@workspace/api/lib/experiences";

const MAX_EVENTS = 5;
const MAX_REVIEWS = 5;

interface Crumb {
  readonly name: string;
  readonly path: string;
}

/** Schema.org wants a decimal string ("320.00"); the source stays integer halalas. */
const toPrice = (halalas: number) => (halalas / HALALAS_PER_UNIT).toFixed(2);

/**
 * JSON-LD for a listing: `Product` (price, rating, reviews), one `Event` per
 * upcoming date, and the breadcrumb trail. Only real numbers go in: no rating
 * block without reviews, no availability claim without an open slot.
 */
export const getExperienceJsonLd = (
  experience: ExperienceDetailDto,
  locale: string,
  crumbs: Crumb[],
) => {
  const url = absoluteUrl(
    localePath(locale, pathsConfig.experiences.experience(experience.slug)),
  );
  const images =
    experience.images.length > 0
      ? experience.images.map((key) => absoluteUrl(getExperienceImageUrl(key)))
      : [absoluteUrl("/opengraph-image.png")];
  const openSlots = experience.slots.filter((slot) => slot.seatsLeft > 0);
  const offer = {
    "@type": "Offer",
    url,
    price: toPrice(experience.priceHalalas),
    priceCurrency: experience.currency,
    availability:
      openSlots.length > 0
        ? "https://schema.org/InStock"
        : "https://schema.org/SoldOut",
  };
  const place = {
    "@type": "Place",
    name: experience.meetingPoint ?? experience.cityLabel,
    address: {
      "@type": "PostalAddress",
      addressLocality: experience.cityLabel,
      addressCountry: experience.country,
    },
    ...(experience.latitude !== null &&
      experience.longitude !== null && {
        geo: {
          "@type": "GeoCoordinates",
          latitude: experience.latitude,
          longitude: experience.longitude,
        },
      }),
  };
  const organizer = { "@type": "Person", name: experience.host.name };

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product",
        "@id": `${url}#product`,
        name: experience.title,
        description: experience.description,
        url,
        image: images,
        category: experience.category,
        inLanguage: locale,
        brand: { "@type": "Organization", name: appConfig.name },
        offers: offer,
        ...(experience.reviews.count > 0 && {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: experience.reviews.average,
            reviewCount: experience.reviews.count,
            bestRating: 5,
            worstRating: 1,
          },
          review: experience.reviews.items
            .slice(0, MAX_REVIEWS)
            .map((review) => ({
              "@type": "Review",
              datePublished: review.createdAt,
              reviewBody: review.comment,
              author: {
                "@type": "Person",
                name: review.author.name || appConfig.name,
              },
              reviewRating: {
                "@type": "Rating",
                ratingValue: review.rating,
                bestRating: 5,
                worstRating: 1,
              },
            })),
        }),
      },
      ...experience.slots.slice(0, MAX_EVENTS).map((slot) => ({
        "@type": "Event",
        "@id": `${url}#slot-${slot.id}`,
        name: experience.title,
        description: experience.description,
        url,
        image: images,
        startDate: slot.startsAt,
        endDate: slot.endsAt,
        eventStatus: "https://schema.org/EventScheduled",
        eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
        maximumAttendeeCapacity: experience.maxGuests,
        remainingAttendeeCapacity: slot.seatsLeft,
        location: place,
        organizer,
        offers: {
          ...offer,
          availability:
            slot.seatsLeft > 0
              ? "https://schema.org/InStock"
              : "https://schema.org/SoldOut",
        },
      })),
      {
        "@type": "BreadcrumbList",
        itemListElement: crumbs.map((crumb, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: crumb.name,
          item: absoluteUrl(localePath(locale, crumb.path)),
        })),
      },
    ],
  };
};
