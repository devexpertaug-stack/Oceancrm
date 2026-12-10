import type { SupabaseClient } from "@supabase/supabase-js";

import { supabaseAdmin } from "@/lib/ai/admin-client";
import { loadAiConfig } from "@/lib/ai/config";
import { buildConversationContext } from "@/lib/ai/context";
import { generateReply } from "@/lib/ai/generate";
import { logAiUsage } from "@/lib/ai/usage";

// ============================================================
// Lead routing — who on the team should own this new lead?
//
//   'round_robin' → the available member with the fewest open leads
//                   (ties go to whoever was assigned least recently).
//   'ai'          → the model reads the customer's messages and the
//                   team's specialties ("Rentals, Marina", "Luxury
//                   villas, speaks Arabic") and picks the best fit.
//                   Falls back to round robin when there's no AI key,
//                   the model's answer can't be used, or no member has
//                   specialties filled in.
//   'off'         → nothing happens; admins assign by hand.
//
// Only members with `accepting_leads = true` are candidates. Agents
// are preferred; if the account has no available agents, admins and
// the owner take the lead instead so nothing sits unowned.
// ============================================================

export type AutoAssignMode = "off" | "round_robin" | "ai";

export interface RoutingCandidate {
  userId: string;
  name: string;
  role: string;
  specialties: string | null;
  openLeads: number;
  lastAssignedAt: string | null;
}

export interface RoutingDecision {
  userId: string;
  method: "ai" | "round_robin";
  reason: string;
}

export function isAutoAssignMode(v: unknown): v is AutoAssignMode {
  return v === "off" || v === "round_robin" || v === "ai";
}

/** Fewest open leads first, then least recently assigned. Pure. */
export function pickLeastLoaded(candidates: RoutingCandidate[]): RoutingCandidate | null {
  if (candidates.length === 0) return null;
  const sorted = [...candidates].sort((a, b) => {
    if (a.openLeads !== b.openLeads) return a.openLeads - b.openLeads;
    const at = a.lastAssignedAt ? Date.parse(a.lastAssignedAt) : 0;
    const bt = b.lastAssignedAt ? Date.parse(b.lastAssignedAt) : 0;
    if (at !== bt) return at - bt;
    return a.name.localeCompare(b.name);
  });
  return sorted[0];
}

export function buildRoutingPrompt(candidates: RoutingCandidate[]): string {
  const roster = candidates
    .map(
      (c, i) =>
        `${i + 1}. ${c.name} — specialties: ${c.specialties?.trim() || "general"} — open leads: ${c.openLeads}`,
    )
    .join("\n");
  return `You route new WhatsApp leads for a real-estate agency to the best team member.

Team members available right now:
${roster}

Read the customer's messages and pick the member whose specialties best match what the customer wants (area / community, buy vs rent, property type, budget segment, language). When two members fit equally, prefer the one with fewer open leads. When nothing in the conversation matches any specialty, pick the member with the fewest open leads.

Respond with ONLY this JSON, no prose:
{"member": <number from the list>, "reason": "one short sentence"}`;
}

/** Parse the model's pick into a candidate. Returns null when unusable. */
export function parseRoutingChoice(
  raw: string,
  candidates: RoutingCandidate[],
): { candidate: RoutingCandidate; reason: string } | null {
  if (!raw) return null;
  let index: number | null = null;
  let reason = "";
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start !== -1 && end > start) {
    try {
      const obj = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
      const m = obj.member;
      index = typeof m === "number" ? m : typeof m === "string" ? Number.parseInt(m, 10) : null;
      reason = typeof obj.reason === "string" ? obj.reason.trim().slice(0, 240) : "";
    } catch {
      index = null;
    }
  }
  if (index === null) {
    const bare = raw.trim().match(/^\D*(\d+)/);
    if (bare) index = Number.parseInt(bare[1], 10);
  }
  if (index === null || !Number.isInteger(index) || index < 1 || index > candidates.length) {
    return null;
  }
  return { candidate: candidates[index - 1], reason };
}

/** Load the routing candidates for an account. */
export async function loadCandidates(
  db: SupabaseClient,
  accountId: string,
): Promise<RoutingCandidate[]> {
  const { data: members, error } = await db
    .from("profiles")
    .select("user_id, full_name, email, account_role, specialties, accepting_leads, last_assigned_at")
    .eq("account_id", accountId);
  if (error || !members) return [];

  type Row = {
    user_id: string;
    full_name: string | null;
    email: string | null;
    account_role: string;
    specialties: string | null;
    accepting_leads: boolean | null;
    last_assigned_at: string | null;
  };
  const available = (members as Row[]).filter(
    (m) => m.accepting_leads !== false && m.account_role !== "viewer",
  );
  const agents = available.filter((m) => m.account_role === "agent");
  const pool = agents.length > 0 ? agents : available;
  if (pool.length === 0) return [];

  const { data: open } = await db
    .from("conversations")
    .select("assigned_agent_id")
    .eq("account_id", accountId)
    .neq("status", "closed")
    .in(
      "assigned_agent_id",
      pool.map((m) => m.user_id),
    );
  const counts = new Map<string, number>();
  for (const row of (open ?? []) as { assigned_agent_id: string | null }[]) {
    if (!row.assigned_agent_id) continue;
    counts.set(row.assigned_agent_id, (counts.get(row.assigned_agent_id) ?? 0) + 1);
  }

  return pool.map((m) => ({
    userId: m.user_id,
    name: m.full_name?.trim() || m.email || "Team member",
    role: m.account_role,
    specialties: m.specialties,
    openLeads: counts.get(m.user_id) ?? 0,
    lastAssignedAt: m.last_assigned_at,
  }));
}

/** Decide who should own the conversation. Does not write anything. */
export async function decideAssignee(args: {
  db: SupabaseClient;
  accountId: string;
  conversationId: string;
  mode: AutoAssignMode;
}): Promise<RoutingDecision | null> {
  const { db, accountId, conversationId, mode } = args;
  if (mode === "off") return null;

  const candidates = await loadCandidates(db, accountId);
  if (candidates.length === 0) return null;

  const fallback = (): RoutingDecision | null => {
    const pick = pickLeastLoaded(candidates);
    return pick
      ? {
          userId: pick.userId,
          method: "round_robin",
          reason: `Round robin: ${pick.name} had the fewest open leads (${pick.openLeads}).`,
        }
      : null;
  };

  if (candidates.length === 1) {
    return {
      userId: candidates[0].userId,
      method: "round_robin",
      reason: `Only available team member: ${candidates[0].name}.`,
    };
  }

  const anySpecialties = candidates.some((c) => c.specialties && c.specialties.trim());
  if (mode !== "ai" || !anySpecialties) return fallback();

  const config = await loadAiConfig(db, accountId).catch(() => null);
  if (!config) return fallback();

  try {
    const messages = await buildConversationContext(db, conversationId, 12);
    if (!messages.some((m) => m.role === "user")) return fallback();
    const { text, usage } = await generateReply({
      config,
      systemPrompt: buildRoutingPrompt(candidates),
      messages,
    });
    void logAiUsage(db, {
      accountId,
      conversationId,
      mode: "lead_route",
      provider: config.provider,
      model: config.model,
      usage,
    });
    const choice = parseRoutingChoice(text, candidates);
    if (!choice) return fallback();
    return {
      userId: choice.candidate.userId,
      method: "ai",
      reason: `AI: ${choice.reason || `best match for ${choice.candidate.name}'s specialties`}`,
    };
  } catch (err) {
    console.warn("[lead-routing] AI routing failed, using round robin:", err);
    return fallback();
  }
}

/**
 * Route an unassigned conversation (webhook / AI handoff) or, with
 * `force`, re-route an assigned one (the "Assign with AI" button).
 * Uses the service role; callers are responsible for authorising the
 * request. Never throws.
 */
export async function routeConversation(args: {
  accountId: string;
  conversationId: string;
  /** Override the account's configured mode (manual button). */
  mode?: AutoAssignMode;
  force?: boolean;
}): Promise<RoutingDecision | null> {
  const { accountId, conversationId, force = false } = args;
  try {
    const db = supabaseAdmin();

    let mode = args.mode;
    if (!mode) {
      const { data: account } = await db
        .from("accounts")
        .select("auto_assign_mode")
        .eq("id", accountId)
        .maybeSingle();
      const configured = (account as { auto_assign_mode?: unknown } | null)?.auto_assign_mode;
      mode = isAutoAssignMode(configured) ? configured : "off";
    }
    if (mode === "off") return null;

    const decision = await decideAssignee({ db, accountId, conversationId, mode });
    if (!decision) return null;

    let query = db
      .from("conversations")
      .update({
        assigned_agent_id: decision.userId,
        assignment_reason: decision.reason,
      })
      .eq("id", conversationId)
      .eq("account_id", accountId);
    if (!force) query = query.is("assigned_agent_id", null);
    const { data: updated, error } = await query.select("id");
    if (error) {
      console.error("[lead-routing] assignment write failed:", error);
      return null;
    }
    if (!updated || updated.length === 0) return null; // someone got there first

    await db
      .from("profiles")
      .update({ last_assigned_at: new Date().toISOString() })
      .eq("user_id", decision.userId)
      .eq("account_id", accountId);

    return decision;
  } catch (err) {
    console.error("[lead-routing] failed:", err);
    return null;
  }
}
