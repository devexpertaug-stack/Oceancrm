"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  CalendarCheck,
  Check,
  FileText,
  MapPinned,
  Phone,
  Plus,
  RotateCcw,
  Trash2,
  Users,
  MessageCircle,
} from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { memberName, useTeamMembers } from "@/hooks/use-team-members";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/property/native-select";
import { TaskFormDialog } from "@/components/property/task-form-dialog";
import { contactLabel } from "@/components/property/use-contact-options";
import type { Task, TaskType } from "@/lib/property/types";
import { bucketFor, type TaskBucket } from "@/lib/property/tasks";
import { cn } from "@/lib/utils";

const TYPE_ICONS: Record<TaskType, typeof Phone> = {
  follow_up: MessageCircle,
  call: Phone,
  site_visit: MapPinned,
  meeting: Users,
  documents: FileText,
};

type Bucket = TaskBucket;

export default function TasksPage() {
  return (
    <Suspense fallback={null}>
      <TasksInner />
    </Suspense>
  );
}

function TasksInner() {
  const t = useTranslations("Property.tasks");
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { accountId, accountRole, user } = useAuth();
  const isAdmin = accountRole === "owner" || accountRole === "admin";
  const canWrite = isAdmin || accountRole === "agent";
  const { members } = useTeamMembers();

  const [rows, setRows] = useState<Task[] | null>(null);
  const [tab, setTab] = useState<Bucket>("today");
  const [owner, setOwner] = useState<string>("all");
  const [formOpen, setFormOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    if (!accountId) return;
    const since = new Date();
    since.setDate(since.getDate() - 30);
    const { data, error } = await createClient()
      .from("tasks")
      .select("*, contact:contacts(id, name, phone), property:properties(id, title)")
      .or(`status.eq.open,completed_at.gte.${since.toISOString()}`)
      .order("due_at", { ascending: true })
      .limit(500);
    if (error) {
      toast.error(t("loadFailed"), { description: error.message });
      setRows([]);
      return;
    }
    setRows((data ?? []) as Task[]);
    setNow(new Date());
  }, [accountId, t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset/load on open, as elsewhere in the app
    void load();
  }, [load]);

  useEffect(() => {
    if (searchParams.get("new") === "1" && canWrite) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset/load on open, as elsewhere in the app
      setFormOpen(true);
      router.replace("/tasks");
    }
  }, [searchParams, canWrite, router]);

  const visible = useMemo(
    () => (rows ?? []).filter((r) => owner === "all" || (owner === "me" ? r.assigned_to === user?.id : r.assigned_to === owner)),
    [rows, owner, user?.id],
  );

  const buckets = useMemo(() => {
    const b: Record<Bucket, Task[]> = { overdue: [], today: [], upcoming: [], done: [] };
    for (const r of visible) b[bucketFor(r, now)].push(r);
    b.done.sort((a, c) => (c.completed_at ?? "").localeCompare(a.completed_at ?? ""));
    return b;
  }, [visible, now]);

  // Land on the most urgent non-empty tab on first load.
  const [autoTabbed, setAutoTabbed] = useState(false);
  useEffect(() => {
    if (autoTabbed || rows === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset/load on open, as elsewhere in the app
    setAutoTabbed(true);
    if (buckets.overdue.length) setTab("overdue");
    else if (!buckets.today.length && buckets.upcoming.length) setTab("upcoming");
  }, [rows, buckets, autoTabbed]);

  async function setStatus(task: Task, status: "open" | "done") {
    const { error } = await createClient().from("tasks").update({ status }).eq("id", task.id);
    if (error) {
      toast.error(t("saveFailed"), { description: error.message });
      return;
    }
    toast.success(status === "done" ? t("completed") : t("reopened"));
    void load();
  }

  async function remove(task: Task) {
    const { error } = await createClient().from("tasks").delete().eq("id", task.id);
    if (error) {
      toast.error(t("deleteFailed"), { description: error.message });
      return;
    }
    void load();
  }

  const dateFmt = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" });
  const timeFmt = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });

  const tabs: { id: Bucket; tone: string }[] = [
    { id: "overdue", tone: "text-rose-600 dark:text-rose-400" },
    { id: "today", tone: "text-primary" },
    { id: "upcoming", tone: "text-foreground" },
    { id: "done", tone: "text-muted-foreground" },
  ];
  const list = buckets[tab];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-border bg-card p-1 shadow-xs">
          {tabs.map(({ id, tone }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={cn(
                "inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                tab === id ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {t(`tab_${id}`)}
              <span
                className={cn(
                  "rounded-full px-1.5 text-xs tabular-nums",
                  tab === id ? "bg-white/20 text-primary-foreground" : cn("bg-muted", tone),
                )}
              >
                {buckets[id].length}
              </span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <NativeSelect value={owner} onChange={(e) => setOwner(e.target.value)} className="w-44" aria-label={t("fieldAssignee")}>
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
          {canWrite && (
            <Button onClick={() => setFormOpen(true)}>
              <Plus className="size-4" />
              {t("add")}
            </Button>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        {rows === null ? (
          <div className="space-y-px">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-16 animate-pulse bg-muted/40" />
            ))}
          </div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <CalendarCheck className="size-6" />
            </div>
            <div>
              <p className="font-semibold text-foreground">{t(`empty_${tab}`)}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t("emptyBody")}</p>
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {list.map((task) => {
              const Icon = TYPE_ICONS[task.type] ?? CalendarCheck;
              const due = new Date(task.due_at);
              const overdue = bucketFor(task, now) === "overdue";
              const ownerName = memberName(members, task.assigned_to);
              return (
                <li key={task.id} className="flex items-center gap-4 px-4 py-3 hover:bg-muted/40">
                  <button
                    type="button"
                    disabled={!canWrite}
                    onClick={() => setStatus(task, task.status === "done" ? "open" : "done")}
                    aria-label={task.status === "done" ? t("reopen") : t("complete")}
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                      task.status === "done"
                        ? "border-emerald-500 bg-emerald-500 text-white"
                        : "border-border text-transparent hover:border-emerald-500 hover:text-emerald-500",
                    )}
                  >
                    <Check className="size-3.5" strokeWidth={3} />
                  </button>
                  <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", task.type === "site_visit" ? "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" : "bg-primary/10 text-primary")}>
                    <Icon className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={cn("truncate text-sm font-medium", task.status === "done" ? "text-muted-foreground line-through" : "text-foreground")}>
                      {task.title}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {t(`type_${task.type}`)}
                      {task.contact && (
                        <>
                          {" · "}
                          <Link href={`/contacts?contact=${task.contact.id}`} className="font-medium text-foreground hover:underline">
                            {contactLabel(task.contact)}
                          </Link>
                        </>
                      )}
                      {task.property && <> · {task.property.title}</>}
                      {task.notes && <> · {task.notes}</>}
                    </p>
                  </div>
                  {ownerName && (
                    <span className="hidden shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground md:inline">
                      {ownerName}
                    </span>
                  )}
                  <div className="w-28 shrink-0 text-right">
                    <p className={cn("text-sm font-medium tabular-nums", overdue ? "text-rose-600 dark:text-rose-400" : "text-foreground")}>
                      {timeFmt.format(due)}
                    </p>
                    <p className="text-xs text-muted-foreground">{dateFmt.format(due)}</p>
                  </div>
                  {canWrite && (
                    <div className="flex shrink-0 gap-1">
                      {task.status === "done" ? (
                        <Button variant="ghost" size="icon-sm" onClick={() => setStatus(task, "open")} aria-label={t("reopen")}>
                          <RotateCcw className="size-4" />
                        </Button>
                      ) : null}
                      <Button variant="ghost" size="icon-sm" onClick={() => remove(task)} aria-label={t("delete")}>
                        <Trash2 className="size-4 text-muted-foreground" />
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <TaskFormDialog open={formOpen} onOpenChange={setFormOpen} onSaved={load} />
    </div>
  );
}
