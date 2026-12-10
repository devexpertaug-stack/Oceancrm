"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useTeamMembers } from "@/hooks/use-team-members";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { NativeSelect } from "@/components/property/native-select";
import { contactLabel, useContactOptions } from "@/components/property/use-contact-options";
import { TASK_TYPES, type TaskType } from "@/lib/property/types";

/** Local "YYYY-MM-DDTHH:mm" for <input type="datetime-local">. */
export function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultDue(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(10, 0, 0, 0);
  return toLocalInput(d);
}

export function TaskFormDialog({
  open,
  onOpenChange,
  contactId,
  contactName,
  defaultType = "follow_up",
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-selects (and locks) the lead, e.g. from the inbox panel. */
  contactId?: string | null;
  contactName?: string | null;
  defaultType?: TaskType;
  onSaved?: () => void;
}) {
  const t = useTranslations("Property.tasks");
  const { accountId, accountRole, user } = useAuth();
  const isAdmin = accountRole === "owner" || accountRole === "admin";
  const { members } = useTeamMembers();
  const contacts = useContactOptions(open && !contactId);

  const [type, setType] = useState<TaskType>(defaultType);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState(defaultDue);
  const [notes, setNotes] = useState("");
  const [lead, setLead] = useState<string>(contactId ?? "");
  const [assignee, setAssignee] = useState<string>("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset/load on open, as elsewhere in the app
    setType(defaultType);
    setTitle("");
    setDue(defaultDue());
    setNotes("");
    setLead(contactId ?? "");
    setAssignee("");
  }, [open, contactId, defaultType]);

  async function save() {
    if (!accountId || !user) return;
    const finalTitle = title.trim() || t(`defaultTitle_${type}`);
    const dueDate = new Date(due);
    if (Number.isNaN(dueDate.getTime())) {
      toast.error(t("dueRequired"));
      return;
    }
    setSaving(true);
    const { error } = await createClient()
      .from("tasks")
      .insert({
        account_id: accountId,
        type,
        title: finalTitle.slice(0, 200),
        notes: notes.trim() || null,
        due_at: dueDate.toISOString(),
        contact_id: lead || null,
        // Empty → the DB trigger assigns it to the lead's owner or to me.
        assigned_to: isAdmin && assignee ? assignee : null,
      });
    setSaving(false);
    if (error) {
      toast.error(t("saveFailed"), { description: error.message });
      return;
    }
    toast.success(t("created"));
    onOpenChange(false);
    onSaved?.();
  }

  const assignable = members.filter((m) => m.role !== "viewer");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("addTitle")}</DialogTitle>
          <DialogDescription>
            {contactId && contactName ? t("addForLead", { name: contactName }) : t("addHint")}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>{t("fieldType")}</Label>
              <NativeSelect value={type} onChange={(e) => setType(e.target.value as TaskType)}>
                {TASK_TYPES.map((v) => (
                  <option key={v} value={v}>
                    {t(`type_${v}`)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="task-due">{t("fieldDue")}</Label>
              <Input id="task-due" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="task-title">{t("fieldTitle")}</Label>
            <Input
              id="task-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t(`defaultTitle_${type}`)}
            />
          </div>
          {!contactId && (
            <div className="grid gap-1.5">
              <Label>{t("fieldLead")}</Label>
              <NativeSelect value={lead} onChange={(e) => setLead(e.target.value)}>
                <option value="">{t("noLead")}</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {contactLabel(c)}
                    {c.name && c.phone ? ` · ${c.phone}` : ""}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          {isAdmin && (
            <div className="grid gap-1.5">
              <Label>{t("fieldAssignee")}</Label>
              <NativeSelect value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                <option value="">{t("assigneeAuto")}</option>
                {assignable.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.full_name || m.email}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="task-notes">{t("fieldNotes")}</Label>
            <Textarea id="task-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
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
