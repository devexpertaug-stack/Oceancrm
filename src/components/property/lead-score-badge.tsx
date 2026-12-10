"use client";

import { Flame, Snowflake, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export type LeadScoreValue = "hot" | "warm" | "cold";

const STYLES: Record<LeadScoreValue, string> = {
  hot: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300",
  warm: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300",
  cold: "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300",
};

const ICONS = { hot: Flame, warm: Sun, cold: Snowflake } as const;

export const LEAD_SCORE_DOT: Record<LeadScoreValue, string> = {
  hot: "bg-rose-500",
  warm: "bg-amber-500",
  cold: "bg-sky-500",
};

/** Hot / Warm / Cold pill. Shows the AI's reason as a tooltip when given. */
export function LeadScoreBadge({
  score,
  reason,
  size = "sm",
  className,
}: {
  score: LeadScoreValue | null | undefined;
  reason?: string | null;
  size?: "xs" | "sm";
  className?: string;
}) {
  const t = useTranslations("Property.score");
  if (!score) {
    return (
      <span
        className={cn(
          "inline-flex items-center rounded-full border border-dashed border-border px-2 text-muted-foreground",
          size === "xs" ? "h-5 text-[11px]" : "h-6 text-xs",
          className,
        )}
      >
        {t("unscored")}
      </span>
    );
  }
  const Icon = ICONS[score];
  return (
    <span
      title={reason ?? undefined}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border font-semibold",
        size === "xs" ? "h-5 px-1.5 text-[11px]" : "h-6 px-2 text-xs",
        STYLES[score],
        className,
      )}
    >
      <Icon className={size === "xs" ? "size-3" : "size-3.5"} />
      {t(score)}
    </span>
  );
}
