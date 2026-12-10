// Pure validation for the "Add team member" and "Edit member" forms.
// Shared by the API routes and their tests; no I/O.

export type MemberRole = "admin" | "agent" | "viewer";

const MEMBER_ROLES: readonly MemberRole[] = ["admin", "agent", "viewer"];

export const MIN_PASSWORD_LENGTH = 8;

export interface NewMemberInput {
  email: string;
  password: string;
  fullName: string;
  role: MemberRole;
  jobTitle: string | null;
  phone: string | null;
  specialties: string | null;
}

export interface MemberProfilePatch {
  specialties?: string | null;
  job_title?: string | null;
  phone?: string | null;
  accepting_leads?: boolean;
  full_name?: string;
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function optionalText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

export function isMemberRole(value: unknown): value is MemberRole {
  return typeof value === "string" && (MEMBER_ROLES as readonly string[]).includes(value);
}

export function validatePassword(password: unknown): string | null {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password.length > 72) {
    return "Password must be 72 characters or fewer.";
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return "Password must contain at least one letter and one number.";
  }
  return null;
}

export function parseNewMember(body: unknown): ParseResult<NewMemberInput> {
  if (!body || typeof body !== "object") {
    return { ok: false, error: "Invalid request body." };
  }
  const b = body as Record<string, unknown>;
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return { ok: false, error: "Enter a valid email address." };
  }
  const fullName = optionalText(b.full_name, 120);
  if (!fullName) {
    return { ok: false, error: "Enter the team member's name." };
  }
  const passwordError = validatePassword(b.password);
  if (passwordError) return { ok: false, error: passwordError };
  const role = b.role ?? "agent";
  if (!isMemberRole(role)) {
    return { ok: false, error: "Role must be admin, agent or viewer." };
  }
  return {
    ok: true,
    value: {
      email,
      password: b.password as string,
      fullName,
      role,
      jobTitle: optionalText(b.job_title, 120),
      phone: optionalText(b.phone, 40),
      specialties: optionalText(b.specialties, 500),
    },
  };
}

/** Pick the editable profile fields out of a PATCH body. Unknown keys are ignored. */
export function parseMemberProfilePatch(body: unknown): MemberProfilePatch {
  if (!body || typeof body !== "object") return {};
  const b = body as Record<string, unknown>;
  const patch: MemberProfilePatch = {};
  if ("specialties" in b) patch.specialties = optionalText(b.specialties, 500);
  if ("job_title" in b) patch.job_title = optionalText(b.job_title, 120);
  if ("phone" in b) patch.phone = optionalText(b.phone, 40);
  if ("accepting_leads" in b && typeof b.accepting_leads === "boolean") {
    patch.accepting_leads = b.accepting_leads;
  }
  if ("full_name" in b) {
    const name = optionalText(b.full_name, 120);
    if (name) patch.full_name = name;
  }
  return patch;
}

/** Generate a readable temporary password that satisfies validatePassword. */
export function generateTempPassword(random: () => number = Math.random): string {
  const words = "ocean harbor villa tower garden marina summit meadow coral river".split(" ");
  const pick = (n: number) => Math.floor(random() * n);
  const word = words[pick(words.length)];
  const cap = word.charAt(0).toUpperCase() + word.slice(1);
  const digits = String(1000 + pick(9000));
  const symbols = "!@#$%&*";
  return `${cap}-${digits}${symbols[pick(symbols.length)]}`;
}
