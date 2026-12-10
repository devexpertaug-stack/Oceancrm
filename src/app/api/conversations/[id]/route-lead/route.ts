// ============================================================
// POST /api/conversations/[id]/route-lead — "Assign with AI".
//
// Admin+. Re-runs lead routing for one conversation, even if it is
// already assigned, and returns who got it and why.
// Body (optional): { mode: 'ai' | 'round_robin' }  (default 'ai')
// ============================================================

import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { routeConversation } from "@/lib/team/lead-routing";
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole("admin");
    const limit = checkRateLimit(`ai-route:${ctx.userId}`, RATE_LIMITS.aiDraft);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const body = (await request.json().catch(() => null)) as { mode?: unknown } | null;
    const mode = body?.mode === "round_robin" ? "round_robin" : "ai";

    const { data: conv } = await ctx.supabase
      .from("conversations")
      .select("id")
      .eq("id", id)
      .eq("account_id", ctx.accountId)
      .maybeSingle();
    if (!conv) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    }

    const decision = await routeConversation({
      accountId: ctx.accountId,
      conversationId: id,
      mode,
      force: true,
    });
    if (!decision) {
      return NextResponse.json(
        {
          error:
            "No one to assign. Make sure at least one team member is accepting leads (Settings → Team).",
        },
        { status: 422 },
      );
    }
    return NextResponse.json({ assigned_to: decision.userId, method: decision.method, reason: decision.reason });
  } catch (err) {
    return toErrorResponse(err);
  }
}
