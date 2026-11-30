import Image from "next/image";

import { cn } from "@workspace/ui";

import { ImagePlaceholder } from "~/modules/common/components/image-placeholder";

import { getExperienceImageUrl } from "../lib/links";

interface GalleryProps {
  /** First-party upload keys. Empty = designed placeholders. */
  readonly images: string[];
  readonly slug: string;
  readonly label: string;
  /** Alt text for photo `index` (1-based). */
  readonly altFor: (index: number, total: number) => string;
  readonly placeholderLabel: string;
}

const MAX_TILES = 5;
const PLACEHOLDER_TILES = 3;

/** How each tile sits in the 4 × 2 desktop mosaic, by number of tiles. */
const SPANS: Record<number, string[]> = {
  1: ["lg:col-span-4 lg:row-span-2"],
  2: ["lg:col-span-2 lg:row-span-2", "lg:col-span-2 lg:row-span-2"],
  3: ["lg:col-span-2 lg:row-span-2", "lg:col-span-2", "lg:col-span-2"],
  4: ["lg:col-span-2 lg:row-span-2", "lg:col-span-2", "", ""],
  5: ["lg:col-span-2 lg:row-span-2", "", "", "", ""],
};

/**
 * Photos as a swipeable strip on phones and a mosaic on desktop. Heights are
 * fixed by aspect ratio, so the page never shifts while photos load.
 * A listing without photos gets brand-toned placeholders in the same frame.
 */
export const Gallery = ({
  images,
  slug,
  label,
  altFor,
  placeholderLabel,
}: GalleryProps) => {
  const hasPhotos = images.length > 0;
  const tiles: (string | null)[] = hasPhotos
    ? images.slice(0, MAX_TILES)
    : Array.from<null>({ length: PLACEHOLDER_TILES }).fill(null);
  const spans = SPANS[tiles.length] ?? [];

  return (
    <ul
      aria-label={label}
      className={cn(
        "-mx-4 flex snap-x snap-mandatory [scrollbar-width:none] gap-3 overflow-x-auto px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:grid lg:h-[28rem] lg:grid-cols-4 lg:grid-rows-2 lg:overflow-hidden lg:rounded-xl lg:px-0 [&::-webkit-scrollbar]:hidden",
      )}
    >
      {tiles.map((key, index) => (
        <li
          key={key ?? index}
          className={cn(
            "bg-secondary relative aspect-4/3 shrink-0 snap-center overflow-hidden rounded-xl lg:aspect-auto lg:rounded-none",
            hasPhotos && tiles.length > 1 ? "w-[88%] sm:w-[70%]" : "w-full",
            "lg:w-auto",
            /* One placeholder is enough on a phone. */
            !hasPhotos && index > 0 && "hidden lg:block",
            spans[index],
          )}
        >
          {key ? (
            <Image
              src={getExperienceImageUrl(key)}
              alt={altFor(index + 1, tiles.length)}
              fill
              loading={index === 0 ? "eager" : "lazy"}
              fetchPriority={index === 0 ? "high" : "auto"}
              sizes={
                index === 0
                  ? "(min-width: 1280px) 608px, (min-width: 1024px) 50vw, 88vw"
                  : "(min-width: 1280px) 304px, (min-width: 1024px) 25vw, 88vw"
              }
              className="object-cover"
            />
          ) : (
            <ImagePlaceholder
              seed={`${slug}-${index}`}
              label={index === 0 ? placeholderLabel : undefined}
              className="size-full"
            />
          )}
        </li>
      ))}
    </ul>
  );
};
