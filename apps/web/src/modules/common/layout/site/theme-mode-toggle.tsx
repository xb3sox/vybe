"use client";

import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

import { useTranslation } from "@workspace/i18n";
import { cn, ThemeMode } from "@workspace/ui";
import { Moon, Sun, SunMoon } from "@workspace/ui-web/icon-set";

const MODES = [
  { mode: ThemeMode.LIGHT, icon: Sun },
  { mode: ThemeMode.DARK, icon: Moon },
  { mode: ThemeMode.SYSTEM, icon: SunMoon },
] as const;

const subscribe = () => () => undefined;

/** Light / dark / system. Lives in the footer, not in the header. */
export const ThemeModeToggle = ({ className }: { className?: string }) => {
  const { t } = useTranslation(["shell", "common"]);
  const { theme, setTheme } = useTheme();
  /* The stored mode is only known in the browser: render no selection on the server. */
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );

  return (
    <div
      role="radiogroup"
      aria-label={t("shell:theme.label")}
      className={cn(
        "border-border inline-flex items-center gap-0.5 rounded-full border p-0.5",
        className,
      )}
    >
      {MODES.map(({ mode, icon: Icon }) => {
        const active = mounted && theme === mode;

        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={t(`common:theme.mode.${mode}`)}
            title={t(`common:theme.mode.${mode}`)}
            onClick={() => setTheme(mode)}
            className={cn(
              "text-muted-foreground hover:text-foreground grid size-9 cursor-pointer place-items-center rounded-full transition-colors duration-200",
              { "bg-secondary text-foreground": active },
            )}
          >
            <Icon className="size-4" aria-hidden />
          </button>
        );
      })}
    </div>
  );
};
