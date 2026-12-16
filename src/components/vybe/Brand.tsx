"use client";

import { cn } from "@/lib/utils";
import { avatarInk } from "@/lib/avatar-palette";

export function Logo({
  size = "md",
  onClick,
}: {
  size?: "sm" | "md" | "lg";
  onClick?: () => void;
}) {
  const dims =
    size === "lg"
      ? { box: "h-11 w-11", text: "text-3xl" }
      : size === "sm"
        ? { box: "h-7 w-7", text: "text-lg" }
        : { box: "h-9 w-9", text: "text-2xl" };
  // without an onClick (e.g. the boot splash) render a non-interactive mark —
  // a focusable <button> that does nothing would be an a11y dead end
  const Wrapper = (onClick ? "button" : "span") as "button" | "span";
  return (
    <Wrapper
      {...(onClick ? { onClick, "aria-label": "VYBE home" } : { "aria-hidden": true })}
      className={cn(
        "flex items-center gap-2.5 rounded-xl",
        onClick && "cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      )}
    >
      <span
        className={`${dims.box} bg-flame-gradient rounded-xl grid place-items-center`}
      >
        <svg viewBox="0 0 24 24" className="h-[62%] w-[62%]" fill="none" aria-hidden>
          {/* single-apex V monogram — both arms share one bottom-center point so
              the mark reads as one crisp V (left arm white, right arm volt) */}
          <path
            d="M4.5 5.5 L12 18.5"
            stroke="#FFFFFF"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M12 18.5 L19.5 5.5"
            style={{ stroke: "var(--volt)" }}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span
        className={`font-display ${dims.text} font-bold tracking-[-0.02em] text-foreground`}
      >
        VYBE
      </span>
    </Wrapper>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
}

export function Avatar({
  name,
  // hex default (same hue as the old var(--flame), which is theme-invariant
  // #ff5a30) so the ink below can be computed per luminance
  color = "#FF5A30",
  size = 36,
  className,
}: {
  name: string;
  color?: string;
  size?: number;
  className?: string;
}) {
  // legacy near-black default (#191411) vanishes on the dark page: render the palette brown
  if (color.toLowerCase() === "#191411") color = "#7A6252";
  // [R36/QA3-4] initials ink follows the palette stop's luminance
  const ink = avatarInk(color);
  // gradient shades toward the ink's contrast side so initials hold >=4.5:1 at both stops
  const [from, to] =
    ink === "#ffffff"
      ? [`color-mix(in srgb, ${color} 85%, black)`, `color-mix(in srgb, ${color} 70%, black)`]
      : [color, `color-mix(in srgb, ${color} 80%, white)`];
  return (
    <span
      role="img"
      className={cn(
        "inline-grid place-items-center rounded-full font-display font-semibold select-none shrink-0",
        className
      )}
      style={{
        width: size,
        height: size,
        background: `linear-gradient(135deg, ${from} 0%, ${to} 100%)`,
        color: ink,
        fontSize: Math.max(11, size * 0.38),
        letterSpacing: "0.02em",
      }}
      title={name}
      aria-label={`Profile: ${name}`}
    >
      {initials(name)}
    </span>
  );
}
