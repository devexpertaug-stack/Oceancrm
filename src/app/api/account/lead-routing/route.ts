// ============================================================
// /api/account/lead-routing
//
//   GET   — current lead visibility + auto-assign mode. Any member.
//   PATCH — change them. Admin+.
//
//   lead_visibility:  'assigned' — agents/viewers only see leads,
//                                  chats, calls and follow-ups
//                                  assigned to them (default)
//                     'all'      — everyone sees everything
//   auto_assign_mode: 'ai' | 'round_robin' | 'off'
// ============================================================

import { NextResponse } from "next/server";

import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/account";
import { isAutoAssignMode } from "@/lib/team/lead-routing";
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    const { data, error } = await ctx.supabase
      .from("accounts")
      .select("lead_visibility, auto_assign_mode")
      .eq("id", ctx.accountId)
      .maybeSingle();
    if (error || !data) {
      return NextResponse.json(
        { error: "Lead routing settings are unavailable. Is migration 071 applied?" },
        { status: 500 },
      );
    }
    return NextResponse.json({ settings: data, role: ctx.role });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requireRole("admin");
    const limit = checkRateLimit(`admin:leadRouting:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const patch: Record<string, string> = {};
    if (body && "lead_visibility" in body) {
      if (body.lead_visibility !== "assigned" && body.lead_visibility !== "all") {
        return NextResponse.json({ error: "lead_visibility must be 'assigned' or 'all'." }, { status: 400 });
      }
      patch.lead_visibility = body.lead_visibility;
    }
    if (body && "auto_assign_mode" in body) {
      if (!isAutoAssignMode(body.auto_assign_mode)) {
        return NextResponse.json(
          { error: "auto_assign_mode must be 'ai', 'round_robin' or 'off'." },
          { status: 400 },
        );
      }
      patch.auto_assign_mode = body.auto_assign_mode;
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
    }

    const { data, error } = await ctx.supabase
      .from("accounts")
      .update(patch)
      .eq("id", ctx.accountId)
      .select("lead_visibility, auto_assign_mode")
      .single();
    if (error) {
      console.error("[PATCH /api/account/lead-routing] update failed:", error);
      return NextResponse.json({ error: "Could not save lead routing settings." }, { status: 500 });
    }
    return NextResponse.json({ settings: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}
