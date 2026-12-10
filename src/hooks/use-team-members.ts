"use client";

import { useEffect, useState } from "react";
import type { AccountMember } from "@/types";

let cache: { at: number; members: AccountMember[] } | null = null;
const TTL_MS = 60_000;

/** Team roster for assignee pickers and owner labels. Cached for a
 *  minute across components so a page with several pickers makes one
 *  request. */
export function useTeamMembers(): { members: AccountMember[]; loading: boolean } {
  const [members, setMembers] = useState<AccountMember[]>(cache?.members ?? []);
  const [loading, setLoading] = useState(!cache);

  useEffect(() => {
    if (cache && Date.now() - cache.at < TTL_MS) return;
    let cancelled = false;
    fetch("/api/account/members")
      .then((r) => (r.ok ? r.json() : { members: [] }))
      .then((body: { members?: AccountMember[] }) => {
        const list = body.members ?? [];
        cache = { at: Date.now(), members: list };
        if (!cancelled) setMembers(list);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { members, loading };
}

export function invalidateTeamMembers() {
  cache = null;
}

export function memberName(members: AccountMember[], userId: string | null | undefined): string | null {
  if (!userId) return null;
  const m = members.find((x) => x.user_id === userId);
  return m ? m.full_name || m.email || null : null;
}
