'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Bot, Check, Copy, KeyRound, Loader2, Shuffle, Users } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { NativeSelect } from '@/components/property/native-select';
import { invalidateTeamMembers } from '@/hooks/use-team-members';
import { generateTempPassword } from '@/lib/team/member-input';
import type { AccountMember } from '@/types';
import { cn } from '@/lib/utils';

function securePassword(): string {
  return generateTempPassword(() => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32);
}

async function copy(text: string, ok: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(ok);
  } catch {
    /* clipboard blocked — the text is still on screen */
  }
}

// ---------------------------------------------------------------
// Add teammate: creates a real login (email + password) directly.
// ---------------------------------------------------------------
export function AddMemberDialog({
  open,
  onOpenChange,
  canCreateAdmin,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canCreateAdmin: boolean;
  onCreated: () => void;
}) {
  const t = useTranslations('Settings.team');
  const tRoles = useTranslations('Settings.roles');
  const [form, setForm] = useState({
    full_name: '',
    email: '',
    role: 'agent',
    job_title: '',
    phone: '',
    specialties: '',
    password: '',
  });
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the form each time it opens
    setForm({ full_name: '', email: '', role: 'agent', job_title: '', phone: '', specialties: '', password: securePassword() });
    setCreated(null);
  }, [open]);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit() {
    setSaving(true);
    try {
      const res = await fetch('/api/account/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || t('addFailed'));
        return;
      }
      invalidateTeamMembers();
      setCreated({ email: form.email.trim().toLowerCase(), password: form.password });
      onCreated();
    } catch {
      toast.error(t('addFailed'));
    } finally {
      setSaving(false);
    }
  }

  const loginUrl = typeof window !== 'undefined' ? `${window.location.origin}/login` : '/login';
  const handover = created ? t('handoverText', { url: loginUrl, email: created.email, password: created.password }) : '';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                  <Check className="size-4" />
                </span>
                {t('createdTitle')}
              </DialogTitle>
              <DialogDescription>{t('createdHint')}</DialogDescription>
            </DialogHeader>
            <pre className="whitespace-pre-wrap rounded-lg border border-border bg-muted/50 p-3 font-mono text-xs text-foreground">
              {handover}
            </pre>
            <DialogFooter>
              <Button variant="outline" onClick={() => copy(handover, t('copied'))}>
                <Copy className="size-4" />
                {t('copyDetails')}
              </Button>
              <Button onClick={() => onOpenChange(false)}>{t('done')}</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('addTitle')}</DialogTitle>
              <DialogDescription>{t('addHint')}</DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 grid gap-1.5 sm:col-span-1">
                <Label htmlFor="tm-name">{t('fullName')}</Label>
                <Input id="tm-name" value={form.full_name} onChange={set('full_name')} />
              </div>
              <div className="col-span-2 grid gap-1.5 sm:col-span-1">
                <Label htmlFor="tm-email">{t('email')}</Label>
                <Input id="tm-email" type="email" value={form.email} onChange={set('email')} />
              </div>
              <div className="grid gap-1.5">
                <Label>{t('role')}</Label>
                <NativeSelect value={form.role} onChange={set('role')}>
                  <option value="agent">{tRoles('agent')}</option>
                  {canCreateAdmin && <option value="admin">{tRoles('admin')}</option>}
                  <option value="viewer">{tRoles('viewer')}</option>
                </NativeSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="tm-title">{t('jobTitle')}</Label>
                <Input id="tm-title" value={form.job_title} onChange={set('job_title')} placeholder={t('jobTitlePlaceholder')} />
              </div>
              <div className="col-span-2 grid gap-1.5">
                <Label htmlFor="tm-phone">{t('phone')}</Label>
                <Input id="tm-phone" value={form.phone} onChange={set('phone')} />
              </div>
              <div className="col-span-2 grid gap-1.5">
                <Label htmlFor="tm-spec">{t('specialties')}</Label>
                <Textarea id="tm-spec" rows={2} value={form.specialties} onChange={set('specialties')} placeholder={t('specialtiesPlaceholder')} />
                <p className="text-xs text-muted-foreground">{t('specialtiesHint')}</p>
              </div>
              <div className="col-span-2 grid gap-1.5">
                <Label htmlFor="tm-pass">{t('password')}</Label>
                <div className="flex gap-2">
                  <Input id="tm-pass" value={form.password} onChange={set('password')} className="font-mono" />
                  <Button type="button" variant="outline" onClick={() => setForm((f) => ({ ...f, password: securePassword() }))}>
                    <Shuffle className="size-4" />
                    {t('generate')}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">{t('passwordHint')}</p>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
                {t('cancel')}
              </Button>
              <Button onClick={submit} disabled={saving}>
                {saving && <Loader2 className="size-4 animate-spin" />}
                {t('createLogin')}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------
// Edit a teammate's routing profile + reset their password.
// ---------------------------------------------------------------
export function MemberProfileDialog({
  member,
  onOpenChange,
  canResetPassword,
  onSaved,
}: {
  member: AccountMember | null;
  onOpenChange: (open: boolean) => void;
  canResetPassword: boolean;
  onSaved: () => void;
}) {
  const t = useTranslations('Settings.team');
  const [form, setForm] = useState({ job_title: '', phone: '', specialties: '', accepting_leads: true });
  const [saving, setSaving] = useState(false);
  const [newPassword, setNewPassword] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (!member) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the member into the form when opened
    setForm({
      job_title: member.job_title ?? '',
      phone: member.phone ?? '',
      specialties: member.specialties ?? '',
      accepting_leads: member.accepting_leads !== false,
    });
    setNewPassword(null);
  }, [member]);

  if (!member) return null;

  async function save() {
    if (!member) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/account/members/${member.user_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          job_title: form.job_title.trim() || null,
          phone: form.phone.trim() || null,
          specialties: form.specialties.trim() || null,
          accepting_leads: form.accepting_leads,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || t('saveFailed'));
        return;
      }
      invalidateTeamMembers();
      toast.success(t('saved'));
      onSaved();
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  async function resetPassword() {
    if (!member) return;
    const password = securePassword();
    setResetting(true);
    try {
      const res = await fetch(`/api/account/members/${member.user_id}/password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || t('resetFailed'));
        return;
      }
      setNewPassword(password);
    } finally {
      setResetting(false);
    }
  }

  return (
    <Dialog open={!!member} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{member.full_name || member.email}</DialogTitle>
          <DialogDescription>{t('editHint')}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="pm-title">{t('jobTitle')}</Label>
            <Input id="pm-title" value={form.job_title} onChange={(e) => setForm((f) => ({ ...f, job_title: e.target.value }))} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pm-phone">{t('phone')}</Label>
            <Input id="pm-phone" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
          </div>
          <div className="col-span-2 grid gap-1.5">
            <Label htmlFor="pm-spec">{t('specialties')}</Label>
            <Textarea
              id="pm-spec"
              rows={2}
              value={form.specialties}
              onChange={(e) => setForm((f) => ({ ...f, specialties: e.target.value }))}
              placeholder={t('specialtiesPlaceholder')}
            />
          </div>
          <label className="col-span-2 flex items-center justify-between gap-3 rounded-lg border border-border p-3">
            <span>
              <span className="block text-sm font-medium text-foreground">{t('acceptingLeads')}</span>
              <span className="block text-xs text-muted-foreground">{t('acceptingLeadsHint')}</span>
            </span>
            <Switch checked={form.accepting_leads} onCheckedChange={(v) => setForm((f) => ({ ...f, accepting_leads: !!v }))} />
          </label>
          {canResetPassword && (
            <div className="col-span-2 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between gap-3">
                <span>
                  <span className="block text-sm font-medium text-foreground">{t('resetPassword')}</span>
                  <span className="block text-xs text-muted-foreground">{t('resetPasswordHint')}</span>
                </span>
                <Button variant="outline" size="sm" onClick={resetPassword} disabled={resetting}>
                  {resetting ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
                  {t('reset')}
                </Button>
              </div>
              {newPassword && (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-md bg-muted px-3 py-2">
                  <code className="font-mono text-sm text-foreground">{newPassword}</code>
                  <Button variant="ghost" size="icon-sm" onClick={() => copy(newPassword, t('copied'))} aria-label={t('copyDetails')}>
                    <Copy className="size-4" />
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            {t('cancel')}
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            {t('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------
// Lead routing: who sees what, and how new leads get an owner.
// ---------------------------------------------------------------
type Routing = { lead_visibility: 'assigned' | 'all'; auto_assign_mode: 'ai' | 'round_robin' | 'off' };

export function LeadRoutingCard() {
  const t = useTranslations('Settings.team');
  const [settings, setSettings] = useState<Routing | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/account/lead-routing', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { settings?: Routing } | null) => {
        if (!cancelled && d?.settings) setSettings(d.settings);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  async function update(patch: Partial<Routing>) {
    if (!settings) return;
    const prev = settings;
    setSettings({ ...settings, ...patch });
    setSaving(true);
    try {
      const res = await fetch('/api/account/lead-routing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || t('saveFailed'));
        setSettings(prev);
        return;
      }
      toast.success(t('routingSaved'));
    } finally {
      setSaving(false);
    }
  }

  if (!settings) return null;

  const modes: { id: Routing['auto_assign_mode']; icon: typeof Bot }[] = [
    { id: 'ai', icon: Bot },
    { id: 'round_robin', icon: Shuffle },
    { id: 'off', icon: Users },
  ];

  return (
    <Card className="py-0">
      <CardContent className="space-y-5 p-5">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{t('routingTitle')}</h3>
          <p className="text-xs text-muted-foreground">{t('routingHint')}</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {modes.map(({ id, icon: Icon }) => (
            <button
              key={id}
              type="button"
              disabled={saving}
              onClick={() => update({ auto_assign_mode: id })}
              className={cn(
                'rounded-lg border p-3 text-left transition-colors',
                settings.auto_assign_mode === id
                  ? 'border-primary bg-primary/5 ring-1 ring-primary'
                  : 'border-border hover:border-primary/40',
              )}
            >
              <Icon className={cn('size-4', settings.auto_assign_mode === id ? 'text-primary' : 'text-muted-foreground')} />
              <p className="mt-2 text-sm font-medium text-foreground">{t(`mode_${id}`)}</p>
              <p className="text-xs text-muted-foreground">{t(`mode_${id}_hint`)}</p>
            </button>
          ))}
        </div>
        <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
          <span>
            <span className="block text-sm font-medium text-foreground">{t('visibilityTitle')}</span>
            <span className="block text-xs text-muted-foreground">
              {settings.lead_visibility === 'assigned' ? t('visibilityAssigned') : t('visibilityAll')}
            </span>
          </span>
          <Switch
            checked={settings.lead_visibility === 'assigned'}
            disabled={saving}
            onCheckedChange={(v) => update({ lead_visibility: v ? 'assigned' : 'all' })}
          />
        </label>
      </CardContent>
    </Card>
  );
}
