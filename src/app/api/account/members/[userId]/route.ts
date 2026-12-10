// ============================================================
// /api/account/members/[userId]
//
//   PATCH  — change a member's role.   Admin+.
//   DELETE — remove a member.          Admin+.
//
// Both delegate to SECURITY DEFINER RPCs from migration 018:
//   - set_member_role(p_user_id, p_new_role)
//   - remove_account_member(p_user_id)
//
// The RPCs do the *real* authorisation work — caller must be
// admin+, target must be in caller's account, target can't be the
// owner, can't be self. The TS layer here only forwards the call
// and maps Postgres SQLSTATEs back to HTTP statuses.
// ============================================================

import { NextResponse } from "next/server";
import type { PostgrestError } from "@supabase/supabase-js";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { isAccountRole } from "@/lib/auth/roles";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { parseMemberProfilePatch } from "@/lib/team/member-input";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { getT } from "@/lib/i18n/translate";

const t = getT("Api");

// Map known SQLSTATEs from the RPCs (see migration 018) onto HTTP
// statuses. The `error.code` field is the SQLSTATE; the `message`
// is the human-readable RAISE message we put in the migration.
function rpcErrorToResponse(err: PostgrestError): NextResponse {
  if (err.code === "42501") {
    return NextResponse.json({ error: err.message }, { status: 403 });
  }
  if (err.code === "22023") {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
  console.error("[members route] unexpected RPC error:", err);
  return NextResponse.json(
    { error: t('account.members.updateFailed') },
    { status: 500 },
  );
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ userId: string }> },
) {
  try {
    const ctx = await requireRole("admin");

    const limit = checkRateLimit(
      `admin:memberRole:${ctx.userId}`,
      RATE_LIMITS.adminAction,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { userId } = await params;

    const body = (await request.json().catch(() => null)) as
      | { role?: unknown }
      | null;
    const role = body?.role;

    // Profile fields (specialties, availability, title, phone) can be
    // edited with or without a role change.
    const profilePatch = parseMemberProfilePatch(body);
    if (Object.keys(profilePatch).length > 0) {
      const { data: target } = await ctx.supabase
        .from("profiles")
        .select("user_id")
        .eq("user_id", userId)
        .eq("account_id", ctx.accountId)
        .maybeSingle();
      if (!target) {
        return NextResponse.json({ error: "Member not found." }, { status: 404 });
      }
      const { error: patchErr } = await supabaseAdmin()
        .from("profiles")
        .update(profilePatch)
        .eq("user_id", userId)
        .eq("account_id", ctx.accountId);
      if (patchErr) {
        console.error("[members PATCH] profile update failed:", patchErr);
        return NextResponse.json(
          { error: t('account.members.updateFailed') },
          { status: 500 },
        );
      }
      if (role === undefined) return NextResponse.json({ ok: true });
    }

    if (!isAccountRole(role)) {
      return NextResponse.json(
        { error: t('account.members.roleInvalid') },
        { status: 400 },
      );
    }

    // The RPC blocks promotion to / demotion from owner, but
    // surface the friendlier 400 before crossing the wire too.
    if (role === "owner") {
      return NextResponse.json(
        {
          error:
            t('account.members.useTransferOwnership'),
        },
        { status: 400 },
      );
    }

    const { error } = await ctx.supabase.rpc("set_member_role", {
      p_user_id: userId,
      p_new_role: role,
    });

    if (error) return rpcErrorToResponse(error);

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ userId: string }> },
) {
  try {
    const ctx = await requireRole("admin");

    const limit = checkRateLimit(
      `admin:memberRemove:${ctx.userId}`,
      RATE_LIMITS.adminAction,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { userId } = await params;

    const { data, error } = await ctx.supabase.rpc("remove_account_member", {
      p_user_id: userId,
    });

    if (error) return rpcErrorToResponse(error);

    // A removed teammate keeps a login (the RPC parks them in a fresh
    // empty account). For a team whose logins the admin hands out,
    // that's a door left open — disable the login as well. Best-effort:
    // the membership removal above is what protects the data.
    try {
      await supabaseAdmin().auth.admin.updateUserById(userId, {
        ban_duration: "876000h",
      });
    } catch (banErr) {
      console.warn("[members DELETE] could not disable the login:", banErr);
    }

    return NextResponse.json({ ok: true, newPersonalAccountId: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}
