import { cn } from "@workspace/ui";

/*
 * Step drawings for the static pages. Plain geometry in the brand's own vocabulary
 * (the bowl and the dot of the Vybe mark): lines take the text colour, the dot takes
 * the action colour. They are decoration, so they are hidden from assistive tech.
 */
const GLYPHS = {
  /* A lens over the city: one place stands out. */
  discover: {
    lines: [
      "M52 22a30 30 0 1 0 0 60a30 30 0 1 0 0-60",
      "M74 74l22 22",
      "M36 52h6M62 52h6",
    ],
    dot: [52, 52, 6],
  },
  /* A ticket with its tear line. */
  book: {
    lines: [
      "M18 38a8 8 0 0 1 8-8h68a8 8 0 0 1 8 8v10a12 12 0 0 0 0 24v10a8 8 0 0 1-8 8H26a8 8 0 0 1-8-8V72a12 12 0 0 0 0-24z",
      "M72 40v6M72 54v6M72 68v6M72 82v2",
    ],
    dot: [46, 60, 7],
  },
  /* The majlis: people gathered in the bowl. */
  go: {
    lines: [
      "M20 56c5 24 20 40 40 40s35-16 40-40",
      "M34 40a6 6 0 1 0 0 .1M86 40a6 6 0 1 0 0 .1",
    ],
    dot: [60, 34, 8],
  },
  /* A five-point star. */
  review: {
    lines: [
      "M60 20l11.8 25.6 28 3.3-20.7 19.1 5.5 27.6L60 81.8 35.4 95.6l5.5-27.6-20.7-19.1 28-3.3z",
    ],
    dot: [60, 60, 6],
  },
  /* A listing card: photo on top, two lines of text. */
  list: {
    lines: [
      "M24 22h72a6 6 0 0 1 6 6v64a6 6 0 0 1-6 6H24a6 6 0 0 1-6-6V28a6 6 0 0 1 6-6z",
      "M18 62h84",
      "M30 76h36M30 86h22",
      "M30 50c8-14 16-14 24-4s14 8 20-4",
    ],
    dot: [82, 36, 5],
  },
  /* Checked and approved. */
  approve: {
    lines: ["M60 20a40 40 0 1 0 0 80a40 40 0 1 0 0-80", "M42 61l12 12 24-26"],
    dot: [92, 28, 6],
  },
  /* A calendar with one date taken. */
  host: {
    lines: [
      "M24 28h72a6 6 0 0 1 6 6v58a6 6 0 0 1-6 6H24a6 6 0 0 1-6-6V34a6 6 0 0 1 6-6z",
      "M18 46h84M40 20v14M80 20v14",
      "M36 62h4M58 62h4M80 62h4M36 80h4M80 80h4",
    ],
    dot: [60, 80, 7],
  },
  /* The Vybe mark: the dot dropping into the bowl. */
  paid: {
    lines: [
      "M24 58c4 24 18 40 36 40s32-16 36-40",
      "M60 14v8M46 20l3 6M74 20l-3 6",
    ],
    dot: [60, 46, 10],
  },
} as const;

export type GlyphName = keyof typeof GLYPHS;

interface StepGlyphProps extends React.ComponentProps<"svg"> {
  readonly name: GlyphName;
}

export const StepGlyph = ({ name, className, ...props }: StepGlyphProps) => {
  const [cx, cy, r] = GLYPHS[name].dot;

  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden
      focusable="false"
      className={cn("size-full", className)}
      {...props}
    >
      <g
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {GLYPHS[name].lines.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <circle cx={cx} cy={cy} r={r} className="fill-primary" />
    </svg>
  );
};
