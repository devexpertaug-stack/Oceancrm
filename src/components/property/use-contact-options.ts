"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export type ContactOption = { id: string; name: string | null; phone: string };

/** Leads the current user can see (RLS-scoped), for pickers. */
export function useContactOptions(enabled: boolean): ContactOption[] {
  const [options, setOptions] = useState<ContactOption[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    createClient()
      .from("contacts")
      .select("id, name, phone")
      .order("updated_at", { ascending: false })
      .limit(500)
      .then(({ data }) => {
        if (!cancelled) setOptions((data ?? []) as ContactOption[]);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return options;
}

export function contactLabel(c: { name?: string | null; phone?: string | null } | null | undefined): string {
  if (!c) return "";
  return c.name?.trim() || c.phone || "";
}
