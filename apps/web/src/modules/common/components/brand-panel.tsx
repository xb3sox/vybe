import { cn } from "@workspace/ui";

import { LogoMark } from "./logo";

interface BrandPanelProps extends Omit<React.ComponentProps<"div">, "title"> {
  readonly title: React.ReactNode;
  readonly description?: React.ReactNode;
}

/**
 * Full-bleed terracotta surface with the brand line. Used beside the auth forms until
 * real photography exists; swap it for a photo then, do not put a stock image here.
 */
export const BrandPanel = ({
  title,
  description,
  className,
  ...props
}: BrandPanelProps) => (
  <div
    className={cn(
      "relative isolate flex h-full flex-col justify-between overflow-hidden bg-[#A8401F] p-12 text-white",
      className,
    )}
    {...props}
  >
    <div
      aria-hidden
      className="pattern-majlis absolute inset-0 -z-10 bg-white! opacity-[0.07]!"
    />
    <LogoMark className="size-14 text-white" />
    <div className="flex max-w-md flex-col gap-4">
      <p className="type-display text-[clamp(2.25rem,3.4vw,3.5rem)] text-white">
        {title}
      </p>
      {description && <p className="type-lead text-white/90">{description}</p>}
    </div>
  </div>
);
