"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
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
import { toLocalInput } from "@/components/property/task-form-dialog";
import { CALL_OUTCOMES, type CallOutcome } from "@/lib/property/types";

export function CallLogDialog({
  open,
  onOpenChange,
  contactId,
  contactName,
  conversationId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contactId?: string | null;
  contactName?: string | null;
  conversationId?: string | null;
  onSaved?: () => void;
}) {
  const t = useTranslations("Property.calls");
  const { accountId } = useAuth();
  const contacts = useContactOptions(open && !contactId);

  const [lead, setLead] = useState(contactId ?? "");
  const [direction, setDirection] = useState<"outbound" | "inbound">("outbound");
  const [channel, setChannel] = useState<"phone" | "whatsapp">("phone");
  const [outcome, setOutcome] = useState<CallOutcome>("connected");
  const [minutes, setMinutes] = useState("");
  const [when, setWhen] = useState(() => toLocalInput(new Date()));
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset/load on open, as elsewhere in the app
    setLead(contactId ?? "");
    setDirection("outbound");
    setChannel("phone");
    setOutcome("connected");
    setMinutes("");
    setWhen(toLocalInput(new Date()));
    setNotes("");
  }, [open, contactId]);

  async function save() {
    if (!accountId) return;
    if (!lead) {
      toast.error(t("leadRequired"));
      return;
    }
    const at = new Date(when);
    const mins = Number(minutes.replace(",", "."));
    setSaving(true);
    const { error } = await createClient()
      .from("calls")
      .insert({
        account_id: accountId,
        contact_id: lead,
        conversation_id: conversationId ?? null,
        direction,
        channel,
        outcome,
        duration_seconds: minutes.trim() && Number.isFinite(mins) && mins >= 0 ? Math.round(mins * 60) : null,
        called_at: Number.isNaN(at.getTime()) ? new Date().toISOString() : at.toISOString(),
        notes: notes.trim() || null,
      });
    setSaving(false);
    if (error) {
      toast.error(t("saveFailed"), { description: error.message });
      return;
    }
    toast.success(t("logged"));
    onOpenChange(false);
    onSaved?.();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("logTitle")}</DialogTitle>
          <DialogDescription>
            {contactId && contactName ? t("logForLead", { name: contactName }) : t("logHint")}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {!contactId && (
            <div className="grid gap-1.5">
              <Label>{t("fieldLead")}</Label>
              <NativeSelect value={lead} onChange={(e) => setLead(e.target.value)}>
                <option value="">{t("pickLead")}</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {contactLabel(c)}
                    {c.name && c.phone ? ` · ${c.phone}` : ""}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>{t("fieldDirection")}</Label>
              <NativeSelect value={direction} onChange={(e) => setDirection(e.target.value as "outbound" | "inbound")}>
                <option value="outbound">{t("outbound")}</option>
                <option value="inbound">{t("inbound")}</option>
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label>{t("fieldChannel")}</Label>
              <NativeSelect value={channel} onChange={(e) => setChannel(e.target.value as "phone" | "whatsapp")}>
                <option value="phone">{t("phone")}</option>
                <option value="whatsapp">{t("whatsapp")}</option>
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label>{t("fieldOutcome")}</Label>
              <NativeSelect value={outcome} onChange={(e) => setOutcome(e.target.value as CallOutcome)}>
                {CALL_OUTCOMES.map((o) => (
                  <option key={o} value={o}>
                    {t(`outcome_${o}`)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="call-mins">{t("fieldMinutes")}</Label>
              <Input id="call-mins" inputMode="decimal" value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder="5" />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="call-when">{t("fieldWhen")}</Label>
            <Input id="call-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="call-notes">{t("fieldNotes")}</Label>
            <Textarea id="call-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("notesPlaceholder")} />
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
