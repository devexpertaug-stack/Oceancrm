"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  Bot,
  Building2,
  CalendarPlus,
  Copy,
  Loader2,
  MapPinned,
  Pencil,
  PhoneCall,
  RefreshCw,
  Sparkles,
  UserRound,
} from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { memberName, useTeamMembers } from "@/hooks/use-team-members";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LeadScoreBadge } from "@/components/property/lead-score-badge";
import { NativeSelect } from "@/components/property/native-select";
import { TaskFormDialog } from "@/components/property/task-form-dialog";
import { CallLogDialog } from "@/components/property/call-log-dialog";
import { formatBudget, formatPrice, propertyShareText } from "@/lib/property/format";
import { rankListings } from "@/lib/property/matching";
import type { Property, Task, TaskType } from "@/lib/property/types";
import type { Contact, Conversation } from "@/types";
import { cn } from "@/lib/utils";

type LeadFields = Pick<
  Contact,
  | "assigned_to"
  | "lead_score"
  | "lead_score_reason"
  | "lead_source"
  | "purpose"
  | "property_type"
  | "preferred_location"
  | "budget_min"
  | "budget_max"
  | "bedrooms"
  | "timeline"
>;

const LEAD_COLUMNS =
  "assigned_to, lead_score, lead_score_reason, lead_source, purpose, property_type, preferred_location, budget_min, budget_max, bedrooms, timeline";

const PURPOSES = ["buy", "rent", "invest", "sell", "lease_out"] as const;

export function LeadPanel({
  contact,
  conversation,
  onConversationPatch,
}: {
  contact: Contact;
  conversation?: Conversation | null;
  onConversationPatch?: (patch: Partial<Conversation>) => void;
}) {
  const t = useTranslations("Property.lead");
  const tShare = useTranslations("Property.share");
  const locale = useLocale();
  const { accountRole, defaultCurrency } = useAuth();
  const isAdmin = accountRole === "owner" || accountRole === "admin";
  const canWrite = isAdmin || accountRole === "agent";
  const { members } = useTeamMembers();

  const [lead, setLead] = useState<LeadFields | null>(null);
  const [listings, setListings] = useState<Property[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [lastCall, setLastCall] = useState<{ called_at: string; outcome: string } | null>(null);
  const [scoring, setScoring] = useState(false);
  const [routing, setRouting] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [taskType, setTaskType] = useState<TaskType>("follow_up");
  const [callOpen, setCallOpen] = useState(false);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [leadRes, propsRes, tasksRes, callRes] = await Promise.all([
      supabase.from("contacts").select(LEAD_COLUMNS).eq("id", contact.id).maybeSingle(),
      supabase.from("properties").select("*").eq("status", "available").limit(200),
      supabase
        .from("tasks")
        .select("*")
        .eq("contact_id", contact.id)
        .eq("status", "open")
        .order("due_at", { ascending: true })
        .limit(3),
      supabase
        .from("calls")
        .select("called_at, outcome")
        .eq("contact_id", contact.id)
        .order("called_at", { ascending: false })
        .limit(1),
    ]);
    setLead((leadRes.data as LeadFields | null) ?? null);
    setListings((propsRes.data ?? []) as Property[]);
    setTasks((tasksRes.data ?? []) as Task[]);
    setLastCall((callRes.data?.[0] as { called_at: string; outcome: string } | undefined) ?? null);
  }, [contact.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const score = conversation?.lead_score ?? lead?.lead_score ?? null;
  const reason = conversation?.lead_score_reason ?? lead?.lead_score_reason ?? null;
  const ownerId = conversation?.assigned_agent_id ?? lead?.assigned_to ?? null;
  const matches = useMemo(() => (lead ? rankListings(lead, listings) : []), [lead, listings]);
  const budget = lead ? formatBudget(lead.budget_min, lead.budget_max, defaultCurrency) : null;

  async function rescore() {
    if (!conversation?.id || scoring) return;
    setScoring(true);
    try {
      const res = await fetch("/api/ai/qualify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: conversation.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || t("scoreFailed"));
        return;
      }
      toast.success(t("scored", { score: t(`score_${data.score}`) }));
      onConversationPatch?.({ lead_score: data.score, lead_score_reason: data.reason ?? null });
      void load();
    } catch {
      toast.error(t("scoreFailed"));
    } finally {
      setScoring(false);
    }
  }

  async function assignWithAi() {
    if (!conversation?.id || routing) return;
    setRouting(true);
    try {
      const res = await fetch(`/api/conversations/${conversation.id}/route-lead`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "ai", force: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || t("assignFailed"));
        return;
      }
      const name = memberName(members, data.assigned_to) ?? t("aTeammate");
      toast.success(t("assignedTo", { name }), { description: data.reason ?? undefined });
      onConversationPatch?.({ assigned_agent_id: data.assigned_to, assignment_reason: data.reason ?? null });
      void load();
    } catch {
      toast.error(t("assignFailed"));
    } finally {
      setRouting(false);
    }
  }

  async function share(p: Property) {
    const text = propertyShareText(p, {
      forSale: tShare("forSale"),
      forRent: tShare("forRent"),
      perMonth: tShare("perMonth"),
      beds: tShare("beds"),
      baths: tShare("baths"),
      sqft: tShare("sqft"),
    });
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("listingCopied"));
    } catch {
      toast.error(t("copyFailed"));
    }
  }

  const dueFmt = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const displayName = contact.name || contact.phone;

  return (
    <div className="space-y-4">
      {/* Score */}
      <section>
        <SectionTitle icon={Sparkles} title={t("score")}>
          {conversation && canWrite && (
            <button
              type="button"
              onClick={() => void rescore()}
              disabled={scoring}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline disabled:opacity-50"
            >
              <RefreshCw className={cn("size-3", scoring && "animate-spin")} />
              {scoring ? t("scoring") : score ? t("rescore") : t("scoreNow")}
            </button>
          )}
        </SectionTitle>
        <div className="mt-2 rounded-lg border border-border bg-muted/30 p-3">
          <LeadScoreBadge score={score} />
          <p className="mt-1.5 text-xs leading-snug text-muted-foreground">{reason || (score ? t("noReason") : t("notScoredHint"))}</p>
        </div>
      </section>

      {/* Owner */}
      <section>
        <SectionTitle icon={UserRound} title={t("owner")}>
          {isAdmin && conversation && (
            <button
              type="button"
              onClick={() => void assignWithAi()}
              disabled={routing}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline disabled:opacity-50"
            >
              {routing ? <Loader2 className="size-3 animate-spin" /> : <Bot className="size-3" />}
              {t("assignWithAi")}
            </button>
          )}
        </SectionTitle>
        <div className="mt-2 rounded-lg border border-border bg-muted/30 p-3">
          <p className="text-sm font-medium text-foreground">{memberName(members, ownerId) ?? t("unassigned")}</p>
          {conversation?.assignment_reason && (
            <p className="mt-1 text-xs leading-snug text-muted-foreground">{conversation.assignment_reason}</p>
          )}
        </div>
      </section>

      {/* Requirements */}
      <section>
        <SectionTitle icon={Building2} title={t("requirements")}>
          {canWrite && (
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
            >
              <Pencil className="size-3" />
              {t("edit")}
            </button>
          )}
        </SectionTitle>
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs">
          <Req label={t("purpose")} value={lead?.purpose ? t(`purpose_${lead.purpose}`) : null} />
          <Req label={t("propertyType")} value={lead?.property_type ?? null} />
          <Req label={t("budget")} value={budget} />
          <Req label={t("bedrooms")} value={lead?.bedrooms ?? null} />
          <Req label={t("location")} value={lead?.preferred_location ?? null} wide />
          <Req label={t("timeline")} value={lead?.timeline ?? null} />
          <Req label={t("source")} value={lead?.lead_source ?? null} />
        </dl>
      </section>

      {/* Actions */}
      {canWrite && (
        <section className="grid grid-cols-3 gap-2">
          <ActionButton icon={PhoneCall} label={t("logCall")} onClick={() => setCallOpen(true)} />
          <ActionButton
            icon={CalendarPlus}
            label={t("followUp")}
            onClick={() => {
              setTaskType("follow_up");
              setTaskOpen(true);
            }}
          />
          <ActionButton
            icon={MapPinned}
            label={t("siteVisit")}
            onClick={() => {
              setTaskType("site_visit");
              setTaskOpen(true);
            }}
          />
        </section>
      )}

      {(tasks.length > 0 || lastCall) && (
        <section className="space-y-1.5 rounded-lg border border-border p-3 text-xs">
          {tasks.map((task) => (
            <div key={task.id} className="flex items-center justify-between gap-2">
              <span className="truncate font-medium text-foreground">{task.title}</span>
              <span className={cn("shrink-0", new Date(task.due_at) < new Date() ? "font-semibold text-rose-600" : "text-muted-foreground")}>
                {dueFmt.format(new Date(task.due_at))}
              </span>
            </div>
          ))}
          {lastCall && (
            <p className="text-muted-foreground">
              {t("lastCall", { when: dueFmt.format(new Date(lastCall.called_at)) })}
            </p>
          )}
        </section>
      )}

      {/* Matching listings */}
      <section>
        <SectionTitle icon={Building2} title={t("matches")} />
        {matches.length === 0 ? (
          <p className="mt-2 text-xs text-muted-foreground">{listings.length ? t("noMatches") : t("noListings")}</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {matches.map((p) => (
              <li key={p.id} className="flex items-center gap-2 rounded-lg border border-border p-2">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Building2 className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-foreground">{p.title}</p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {formatPrice(p.price, p.currency)}
                    {p.location ? ` · ${p.location}` : ""}
                  </p>
                </div>
                <Button variant="ghost" size="icon-sm" onClick={() => void share(p)} title={t("copyListing")} aria-label={t("copyListing")}>
                  <Copy className="size-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <RequirementsDialog open={editOpen} onOpenChange={setEditOpen} contactId={contact.id} lead={lead} onSaved={load} />
      <TaskFormDialog
        open={taskOpen}
        onOpenChange={setTaskOpen}
        contactId={contact.id}
        contactName={displayName}
        defaultType={taskType}
        onSaved={load}
      />
      <CallLogDialog
        open={callOpen}
        onOpenChange={setCallOpen}
        contactId={contact.id}
        contactName={displayName}
        conversationId={conversation?.id ?? null}
        onSaved={load}
      />
    </div>
  );
}

function SectionTitle({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Sparkles;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-1">
      <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
        <Icon className="size-3 text-primary" />
        {title}
      </div>
      {children}
    </div>
  );
}

function Req({ label, value, wide }: { label: string; value: string | null; wide?: boolean }) {
  return (
    <div className={cn("min-w-0", wide && "col-span-2")}>
      <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className={cn("truncate", value ? "font-medium text-foreground" : "text-muted-foreground/60")}>{value || "—"}</dd>
    </div>
  );
}

function ActionButton({ icon: Icon, label, onClick }: { icon: typeof Sparkles; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-center gap-1 rounded-lg border border-border bg-background px-2 py-2.5 text-[11px] font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-primary/5"
    >
      <Icon className="size-4 text-primary" />
      {label}
    </button>
  );
}

function RequirementsDialog({
  open,
  onOpenChange,
  contactId,
  lead,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contactId: string;
  lead: LeadFields | null;
  onSaved: () => void;
}) {
  const t = useTranslations("Property.lead");
  const [form, setForm] = useState({
    purpose: "",
    property_type: "",
    preferred_location: "",
    budget_min: "",
    budget_max: "",
    bedrooms: "",
    timeline: "",
    lead_source: "",
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset/load on open, as elsewhere in the app
    setForm({
      purpose: lead?.purpose ?? "",
      property_type: lead?.property_type ?? "",
      preferred_location: lead?.preferred_location ?? "",
      budget_min: lead?.budget_min != null ? String(lead.budget_min) : "",
      budget_max: lead?.budget_max != null ? String(lead.budget_max) : "",
      bedrooms: lead?.bedrooms ?? "",
      timeline: lead?.timeline ?? "",
      lead_source: lead?.lead_source ?? "",
    });
  }, [open, lead]);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const num = (v: string) => {
    const n = Number(v.replace(/[, ]/g, ""));
    return v.trim() && Number.isFinite(n) && n >= 0 ? n : null;
  };

  async function save() {
    setSaving(true);
    const { error } = await createClient()
      .from("contacts")
      .update({
        purpose: form.purpose || null,
        property_type: form.property_type.trim() || null,
        preferred_location: form.preferred_location.trim() || null,
        budget_min: num(form.budget_min),
        budget_max: num(form.budget_max),
        bedrooms: form.bedrooms.trim() || null,
        timeline: form.timeline.trim() || null,
        lead_source: form.lead_source.trim() || null,
      })
      .eq("id", contactId);
    setSaving(false);
    if (error) {
      toast.error(t("saveFailed"), { description: error.message });
      return;
    }
    toast.success(t("saved"));
    onOpenChange(false);
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("editTitle")}</DialogTitle>
          <DialogDescription>{t("editHint")}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label>{t("purpose")}</Label>
            <NativeSelect value={form.purpose} onChange={set("purpose")}>
              <option value="">—</option>
              {PURPOSES.map((p) => (
                <option key={p} value={p}>
                  {t(`purpose_${p}`)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="req-type">{t("propertyType")}</Label>
            <Input id="req-type" value={form.property_type} onChange={set("property_type")} placeholder={t("propertyTypePlaceholder")} />
          </div>
          <div className="col-span-2 grid gap-1.5">
            <Label htmlFor="req-loc">{t("location")}</Label>
            <Input id="req-loc" value={form.preferred_location} onChange={set("preferred_location")} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="req-min">{t("budgetMin")}</Label>
            <Input id="req-min" inputMode="numeric" value={form.budget_min} onChange={set("budget_min")} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="req-max">{t("budgetMax")}</Label>
            <Input id="req-max" inputMode="numeric" value={form.budget_max} onChange={set("budget_max")} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="req-beds">{t("bedrooms")}</Label>
            <Input id="req-beds" value={form.bedrooms} onChange={set("bedrooms")} placeholder="3 BHK" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="req-time">{t("timeline")}</Label>
            <Input id="req-time" value={form.timeline} onChange={set("timeline")} placeholder={t("timelinePlaceholder")} />
          </div>
          <div className="col-span-2 grid gap-1.5">
            <Label htmlFor="req-src">{t("source")}</Label>
            <Input id="req-src" value={form.lead_source} onChange={set("lead_source")} placeholder={t("sourcePlaceholder")} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            {t("cancel")}
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            {t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
