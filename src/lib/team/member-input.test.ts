import { describe, expect, it } from "vitest";
import {
  generateTempPassword,
  parseMemberProfilePatch,
  parseNewMember,
  validatePassword,
} from "./member-input";

describe("parseNewMember", () => {
  const base = { email: " Sara@Agency.com ", password: "harbor2026", full_name: "Sara K" };

  it("normalises a valid member and defaults the role to agent", () => {
    const r = parseNewMember(base);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.email).toBe("sara@agency.com");
      expect(r.value.role).toBe("agent");
    }
  });

  it("rejects owner as a role", () => {
    expect(parseNewMember({ ...base, role: "owner" }).ok).toBe(false);
  });

  it("requires a name and a valid email", () => {
    expect(parseNewMember({ ...base, full_name: " " }).ok).toBe(false);
    expect(parseNewMember({ ...base, email: "nope" }).ok).toBe(false);
  });
});

describe("validatePassword", () => {
  it("needs 8+ characters with a letter and a number", () => {
    expect(validatePassword("short1")).not.toBeNull();
    expect(validatePassword("lettersonly")).not.toBeNull();
    expect(validatePassword("12345678")).not.toBeNull();
    expect(validatePassword("villa2026")).toBeNull();
  });

  it("generates passwords that pass its own rules", () => {
    for (let i = 0; i < 50; i++) expect(validatePassword(generateTempPassword())).toBeNull();
  });
});

describe("parseMemberProfilePatch", () => {
  it("keeps known fields only", () => {
    expect(
      parseMemberProfilePatch({ specialties: " Rentals ", accepting_leads: false, role: "admin", junk: 1 }),
    ).toEqual({ specialties: "Rentals", accepting_leads: false });
  });

  it("clears a field set to empty", () => {
    expect(parseMemberProfilePatch({ job_title: "" })).toEqual({ job_title: null });
  });
});
