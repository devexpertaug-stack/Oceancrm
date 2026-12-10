"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, Building2, CalendarClock, Flame, MapPinned, Snowflake, Sun } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { contactLabel } from "@/components/property/use-contact-options";
import type { Task } from "@/lib/property/types";
import { cn } from "@/lib/utils";

type Pulse = {
  hot: number;
  warm: number;
  cold: number;
  overdue: number;
  dueToday: number;
  visits: number;
  listings: number;
  upcoming: Task[];
};

async function loadPulse(): Promise<Pulse> {
  const supabase = createClient();
  const now = new Date();
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const weekAhead = new Date(now.getTime() + 7 * 86_400_000);
  const count = (q: PromiseLike<{ count: number | null }>) => Promise.resolve(q).then((r) => r.count ?? 0);
  const contacts = () => supabase.from("contacts").select("id", { count: "exact", head: true });
  const openTasks = () => supabase.from("tasks").select("id", { count: "exact", head: true }).eq("status", "open");

  const [hot, warm, cold, overdue, dueToday, visits, listings, upcoming] = await Promise.all([
    count(contacts().eq("lead_score", "hot")),
    count(contacts().eq("lead_score", "warm")),
    count(contacts().eq("lead_score", "cold")),
    count(openTasks().lt("due_at", now.toISOString())),
    count(openTasks().gte("due_at", now.toISOString()).lte("due_at", endOfToday.toISOString())),
    count(openTasks().eq("type", "site_visit").gte("due_at", now.toISOString()).lte("due_at", weekAhead.toISOString())),
    count(supabase.from("properties").select("id", { count: "exact", head: true }).eq("status", "available")),
    supabase
      .from("tasks")
      .select("*, contact:contacts(id, name, phone)")
      .eq("status", "open")
      .order("due_at", { ascending: true })
      .limit(5)
      .then((r) => (r.data ?? []) as Task[]),
  ]);
  return { hot, warm, cold, overdue, dueToday, visits, listings, upcoming };
}

/** Property-CRM summary row: lead temperature, follow-ups due, site
 *  visits and live inventory. Every number is RLS-scoped, so an agent
 *  sees their own pipeline and an admin sees the whole team's. */
export function LeadPulse({ refreshKey }: { refreshKey?: number }) {
  const t = useTranslations("Dashboard.pulse");
  const locale = useLocale();
  const { accountId } = useAuth();
  const [data, setData] = useState<Pulse | null>(null);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    loadPulse()
      .then((d) => !cancelled && setData(d))
      .catch((err) => console.error("[dashboard] lead pulse failed:", err));
    return () => {
      cancelled = true;
    };
  }, [accountId, refreshKey]);

  const total = data ? data.hot + data.warm + data.cold : 0;
  const pct = (n: number) => (total ? `${(n / total) * 100}%` : "0%");
  const fmt = new Intl.DateTimeFormat(locale, { weekday: "short", hour: "numeric", minute: "2-digit" });

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
      <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-foreground">{t("title")}</h3>
            <p className="text-xs text-muted-foreground">{t("subtitle")}</p>
          </div>
          <Link href="/contacts" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            {t("viewLeads")}
            <ArrowRight className="size-3.5" />
          </Link>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3">
          <ScoreTile icon={Flame} label={t("hot")} value={data?.hot} tone="rose" href="/inbox?filter=hot" />
          <ScoreTile icon={Sun} label={t("warm")} value={data?.warm} tone="amber" href="/inbox?filter=warm" />
          <ScoreTile icon={Snowflake} label={t("cold")} value={data?.cold} tone="sky" href="/inbox?filter=cold" />
        </div>
        <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="bg-rose-500" style={{ width: pct(data?.hot ?? 0) }} />
          <div className="bg-amber-400" style={{ width: pct(data?.warm ?? 0) }} />
          <div className="bg-sky-400" style={{ width: pct(data?.cold ?? 0) }} />
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-3">
          <MiniStat
            icon={CalendarClock}
            label={t("followUps")}
            value={data ? data.dueToday + data.overdue : undefined}
            note={data && data.overdue > 0 ? t("overdue", { count: data.overdue }) : t("dueToday")}
            alert={!!data && data.overdue > 0}
            href="/tasks"
          />
          <MiniStat icon={MapPinned} label={t("visits")} value={data?.visits} note={t("next7Days")} href="/tasks" />
          <MiniStat icon={Building2} label={t("listings")} value={data?.listings} note={t("available")} href="/properties" />
        </div>
      </section>

      <section className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-xs">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground">{t("upcoming")}</h3>
          <Link href="/tasks" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            {t("viewAll")}
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
        {data === null ? (
          <div className="mt-4 space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-10 animate-pulse rounded-lg bg-muted/60" />
            ))}
          </div>
        ) : data.upcoming.length === 0 ? (
          <p className="mt-6 text-center text-sm text-muted-foreground">{t("nothingScheduled")}</p>
        ) : (
          <ul className="mt-3 divide-y divide-border">
            {data.upcoming.map((task) => {
              const late = new Date(task.due_at) < new Date();
              return (
                <li key={task.id} className="flex items-center gap-3 py-2.5">
                  <span
                    className={cn(
                      "size-2 shrink-0 rounded-full",
                      late ? "bg-rose-500" : task.type === "site_visit" ? "bg-amber-500" : "bg-primary",
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{task.title}</p>
                    {task.contact && <p className="truncate text-xs text-muted-foreground">{contactLabel(task.contact)}</p>}
                  </div>
                  <span className={cn("shrink-0 text-xs tabular-nums", late ? "font-semibold text-rose-600 dark:text-rose-400" : "text-muted-foreground")}>
                    {fmt.format(new Date(task.due_at))}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

const TONES = {
  rose: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300",
  amber: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
  sky: "bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300",
} as const;

function ScoreTile({
  icon: Icon,
  label,
  value,
  tone,
  href,
}: {
  icon: typeof Flame;
  label: string;
  value: number | undefined;
  tone: keyof typeof TONES;
  href: string;
}) {
  return (
    <Link href={href} className={cn("rounded-lg px-4 py-3 transition-opacity hover:opacity-85", TONES[tone])}>
      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide">
        <Icon className="size-3.5" />
        {label}
      </div>
      <p className="mt-1 text-3xl font-semibold tabular-nums">{value ?? "–"}</p>
    </Link>
  );
}

function MiniStat({
  icon: Icon,
  label,
  value,
  note,
  alert,
  href,
}: {
  icon: typeof Flame;
  label: string;
  value: number | undefined;
  note: string;
  alert?: boolean;
  href: string;
}) {
  return (
    <Link href={href} className="flex items-center gap-3 rounded-lg p-1 hover:bg-muted/50">
      <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-4" />
      </div>
      <div>
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-sm">
          <span className="text-lg font-semibold tabular-nums text-foreground">{value ?? "–"}</span>{" "}
          <span className={cn("text-xs", alert ? "font-medium text-rose-600 dark:text-rose-400" : "text-muted-foreground")}>{note}</span>
        </p>
      </div>
    </Link>
  );
}
