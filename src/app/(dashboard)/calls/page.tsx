"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { MessageCircle, Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Plus } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { memberName, useTeamMembers } from "@/hooks/use-team-members";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/property/native-select";
import { CallLogDialog } from "@/components/property/call-log-dialog";
import { contactLabel } from "@/components/property/use-contact-options";
import { formatCallDuration } from "@/lib/property/format";
import type { Call, CallOutcome } from "@/lib/property/types";
import { cn } from "@/lib/utils";

const OUTCOME_STYLES: Record<CallOutcome, string> = {
  connected: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  callback_requested: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  no_answer: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  busy: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  voicemail: "bg-slate-100 text-slate-600 dark:bg-slate-500/20 dark:text-slate-300",
  wrong_number: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
};

export default function CallsPage() {
  return (
    <Suspense fallback={null}>
      <CallsInner />
    </Suspense>
  );
}

function CallsInner() {
  const t = useTranslations("Property.calls");
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { accountId, accountRole, user } = useAuth();
  const isAdmin = accountRole === "owner" || accountRole === "admin";
  const canWrite = isAdmin || accountRole === "agent";
  const { members } = useTeamMembers();

  const [rows, setRows] = useState<Call[] | null>(null);
  const [owner, setOwner] = useState("all");
  const [outcome, setOutcome] = useState("all");
  const [open, setOpen] = useState(false);
  const [loadedAt, setLoadedAt] = useState(0);

  const load = useCallback(async () => {
    if (!accountId) return;
    const { data, error } = await createClient()
      .from("calls")
      .select("*, contact:contacts(id, name, phone)")
      .order("called_at", { ascending: false })
      .limit(300);
    if (error) {
      toast.error(t("loadFailed"), { description: error.message });
      setRows([]);
      return;
    }
    setRows((data ?? []) as Call[]);
    setLoadedAt(Date.now());
  }, [accountId, t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset/load on open, as elsewhere in the app
    void load();
  }, [load]);

  useEffect(() => {
    if (searchParams.get("new") === "1" && canWrite) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset/load on open, as elsewhere in the app
      setOpen(true);
      router.replace("/calls");
    }
  }, [searchParams, canWrite, router]);

  const filtered = useMemo(
    () =>
      (rows ?? []).filter(
        (r) =>
          (owner === "all" || (owner === "me" ? r.assigned_to === user?.id : r.assigned_to === owner)) &&
          (outcome === "all" || r.outcome === outcome),
      ),
    [rows, owner, outcome, user?.id],
  );

  const stats = useMemo(() => {
    const weekAgo = loadedAt - 7 * 86_400_000;
    const week = (rows ?? []).filter((r) => new Date(r.called_at).getTime() >= weekAgo);
    const connected = week.filter((r) => r.outcome === "connected");
    const talk = connected.reduce((s, r) => s + (r.duration_seconds ?? 0), 0);
    return {
      week: week.length,
      connectRate: week.length ? Math.round((connected.length / week.length) * 100) : 0,
      talk,
    };
  }, [rows, loadedAt]);

  const fmt = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label={t("statWeek")} value={String(stats.week)} />
        <Stat label={t("statConnectRate")} value={`${stats.connectRate}%`} />
        <Stat label={t("statTalkTime")} value={formatCallDuration(stats.talk)} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <NativeSelect value={owner} onChange={(e) => setOwner(e.target.value)} className="w-44" aria-label={t("fieldOwner")}>
            <option value="all">{isAdmin ? t("everyone") : t("allMine")}</option>
            <option value="me">{t("onlyMine")}</option>
            {isAdmin &&
              members
                .filter((m) => m.user_id !== user?.id && m.role !== "viewer")
                .map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.full_name || m.email}
                  </option>
                ))}
          </NativeSelect>
          <NativeSelect value={outcome} onChange={(e) => setOutcome(e.target.value)} className="w-44" aria-label={t("fieldOutcome")}>
            <option value="all">{t("allOutcomes")}</option>
            {(Object.keys(OUTCOME_STYLES) as CallOutcome[]).map((o) => (
              <option key={o} value={o}>
                {t(`outcome_${o}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
        {canWrite && (
          <Button onClick={() => setOpen(true)}>
            <Plus className="size-4" />
            {t("logTitle")}
          </Button>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        {rows === null ? (
          <div className="space-y-px">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-14 animate-pulse bg-muted/40" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Phone className="size-6" />
            </div>
            <div>
              <p className="font-semibold text-foreground">{t("emptyTitle")}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t("emptyBody")}</p>
            </div>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">{t("colLead")}</th>
                <th className="px-4 py-2.5 font-medium">{t("colOutcome")}</th>
                <th className="hidden px-4 py-2.5 font-medium md:table-cell">{t("colNotes")}</th>
                <th className="hidden px-4 py-2.5 font-medium sm:table-cell">{t("colAgent")}</th>
                <th className="px-4 py-2.5 text-right font-medium">{t("colWhen")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((c) => {
                const Icon =
                  c.channel === "whatsapp"
                    ? MessageCircle
                    : c.outcome === "no_answer" || c.outcome === "busy"
                      ? PhoneMissed
                      : c.direction === "inbound"
                        ? PhoneIncoming
                        : PhoneOutgoing;
                return (
                  <tr key={c.id} className="hover:bg-muted/40">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                          <Icon className="size-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-foreground">{contactLabel(c.contact) || "—"}</p>
                          <p className="text-xs text-muted-foreground">
                            {t(c.direction)} · {t(c.channel)}
                            {c.duration_seconds ? ` · ${formatCallDuration(c.duration_seconds)}` : ""}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", OUTCOME_STYLES[c.outcome])}>
                        {t(`outcome_${c.outcome}`)}
                      </span>
                    </td>
                    <td className="hidden max-w-sm px-4 py-3 text-muted-foreground md:table-cell">
                      <p className="line-clamp-2">{c.notes || "—"}</p>
                    </td>
                    <td className="hidden px-4 py-3 text-muted-foreground sm:table-cell">{memberName(members, c.assigned_to) ?? "—"}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-muted-foreground">
                      {fmt.format(new Date(c.called_at))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <CallLogDialog open={open} onOpenChange={setOpen} onSaved={load} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3 shadow-xs">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{value}</p>
    </div>
  );
}
