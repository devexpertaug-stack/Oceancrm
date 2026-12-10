// ============================================================
// GET /api/account/members
//
// Lists every member of the caller's account. Any member can call
// it (the Members tab is shown to admins+, but agents/viewers see
// a read-only roster too).
//
// Field visibility
//   Sensitive fields (email) are returned only when the caller is
//   admin+. Agents and viewers see name + avatar + role + joined
//   date only. This mirrors the design decision from the planning
//   phase: "agent/viewer sees names only".
// ============================================================

import { NextResponse } from "next/server";

import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/account";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { parseNewMember } from "@/lib/team/member-input";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { canManageMembers, isAccountRole } from "@/lib/auth/roles";
import type { AccountMember } from "@/types";
import { getT } from "@/lib/i18n/translate";

const t = getT("Api");

interface ProfileRow {
  user_id: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
  account_role: string;
  created_at: string;
  specialties: string | null;
  accepting_leads: boolean | null;
  job_title: string | null;
  phone: string | null;
}

export async function GET() {
  try {
    const ctx = await getCurrentAccount();

    // RLS on profiles allows reading any row whose account matches
    // the caller's, so this query is naturally account-scoped.
    const { data, error } = await ctx.supabase
      .from("profiles")
      .select(
        "user_id, full_name, email, avatar_url, account_role, created_at, specialties, accepting_leads, job_title, phone",
      )
      .eq("account_id", ctx.accountId)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("[GET /api/account/members] fetch error:", error);
      return NextResponse.json(
        { error: t('account.members.loadFailed') },
        { status: 500 },
      );
    }

    const canSeeEmails = canManageMembers(ctx.role);

    const members: AccountMember[] = (data as ProfileRow[]).flatMap((row) => {
      // Defensive: the DB enum should never let an unknown role
      // through, but if a migration ever broadens the enum without
      // updating TS, skip the row rather than crash the page.
      if (!isAccountRole(row.account_role)) return [];
      return [
        {
          user_id: row.user_id,
          full_name: row.full_name ?? "",
          email: canSeeEmails ? row.email : null,
          avatar_url: row.avatar_url,
          role: row.account_role,
          joined_at: row.created_at,
          specialties: row.specialties ?? null,
          accepting_leads: row.accepting_leads ?? true,
          job_title: row.job_title ?? null,
          phone: canSeeEmails ? (row.phone ?? null) : null,
        },
      ];
    });

    return NextResponse.json({ members });
  } catch (err) {
    return toErrorResponse(err);
  }
}

// ============================================================
// POST /api/account/members — create a teammate's login.  Admin+.
//
// Body: { email, password, full_name, role?, job_title?, phone?,
//         specialties? }
//
// Creates the auth user with the service role, already confirmed, and
// stamps app_metadata.join_account_id / join_account_role so the
// signup trigger (migration 071) puts them straight into this account.
// The admin hands the email + password to the teammate, who signs in
// at /login — no invite link, no email round trip.
// ============================================================
export async function POST(request: Request) {
  try {
    const ctx = await requireRole("admin");

    const limit = checkRateLimit(
      `admin:memberCreate:${ctx.userId}`,
      RATE_LIMITS.adminAction,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const parsed = parseNewMember(await request.json().catch(() => null));
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const input = parsed.value;

    // Only the owner may mint another admin.
    if (input.role === "admin" && ctx.role !== "owner") {
      return NextResponse.json(
        { error: "Only the account owner can create admins." },
        { status: 403 },
      );
    }

    const admin = supabaseAdmin();
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: input.email,
      password: input.password,
      email_confirm: true,
      user_metadata: { full_name: input.fullName },
      app_metadata: {
        join_account_id: ctx.accountId,
        join_account_role: input.role,
      },
    });

    if (createErr || !created?.user) {
      const msg = createErr?.message ?? "";
      if (/already|registered|exists/i.test(msg)) {
        return NextResponse.json(
          { error: "A user with this email already exists." },
          { status: 409 },
        );
      }
      console.error("[POST /api/account/members] createUser failed:", createErr);
      return NextResponse.json(
        { error: "Could not create the login. Check the server logs." },
        { status: 500 },
      );
    }

    const newUserId = created.user.id;

    // The trigger created the profile in this account. Fill in the
    // routing details and confirm the link actually happened — an
    // older database without migration 071 would have given the new
    // user their own solo account instead.
    const { data: profile, error: profileErr } = await admin
      .from("profiles")
      .update({
        full_name: input.fullName,
        job_title: input.jobTitle,
        phone: input.phone,
        specialties: input.specialties,
      })
      .eq("user_id", newUserId)
      .select("account_id, account_role")
      .maybeSingle();

    if (profileErr || !profile || profile.account_id !== ctx.accountId) {
      console.error(
        "[POST /api/account/members] new profile not linked to the account — is migration 071 applied?",
        profileErr,
      );
      await admin.auth.admin.deleteUser(newUserId).catch(() => {});
      return NextResponse.json(
        {
          error:
            "The login was not linked to your account. Apply the latest database migration (071) and try again.",
        },
        { status: 500 },
      );
    }

    return NextResponse.json(
      {
        member: {
          user_id: newUserId,
          full_name: input.fullName,
          email: input.email,
          avatar_url: null,
          role: profile.account_role,
          joined_at: new Date().toISOString(),
          specialties: input.specialties,
          accepting_leads: true,
          job_title: input.jobTitle,
          phone: input.phone,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    return toErrorResponse(err);
  }
}
