// ============================================================
// POST /api/account/members/[userId]/password — admin sets a new
// password for a teammate (forgotten password, first-day handover).
//
// Admin+ only. Admins cannot reset the owner's password; only the
// owner can reset an admin's. Nobody resets their own here — that's
// Settings → Security, which asks for the current password.
// ============================================================

import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { validatePassword } from "@/lib/team/member-input";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ userId: string }> },
) {
  try {
    const ctx = await requireRole("admin");

    const limit = checkRateLimit(
      `admin:memberPassword:${ctx.userId}`,
      RATE_LIMITS.adminAction,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { userId } = await params;
    if (userId === ctx.userId) {
      return NextResponse.json(
        { error: "Change your own password from Settings → Security." },
        { status: 400 },
      );
    }

    const body = (await request.json().catch(() => null)) as { password?: unknown } | null;
    const passwordError = validatePassword(body?.password);
    if (passwordError) {
      return NextResponse.json({ error: passwordError }, { status: 400 });
    }

    const { data: target } = await ctx.supabase
      .from("profiles")
      .select("account_role")
      .eq("user_id", userId)
      .eq("account_id", ctx.accountId)
      .maybeSingle();
    if (!target) {
      return NextResponse.json({ error: "Member not found." }, { status: 404 });
    }
    if (target.account_role === "owner" || (target.account_role === "admin" && ctx.role !== "owner")) {
      return NextResponse.json(
        { error: "You can't reset the password of someone at or above your role." },
        { status: 403 },
      );
    }

    const { error } = await supabaseAdmin().auth.admin.updateUserById(userId, {
      password: body!.password as string,
    });
    if (error) {
      console.error("[member password] update failed:", error);
      return NextResponse.json({ error: "Could not update the password." }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
