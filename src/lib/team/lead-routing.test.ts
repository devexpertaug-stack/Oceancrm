import { describe, expect, it } from "vitest";
import {
  buildRoutingPrompt,
  parseRoutingChoice,
  pickLeastLoaded,
  type RoutingCandidate,
} from "./lead-routing";

const c = (over: Partial<RoutingCandidate>): RoutingCandidate => ({
  userId: "u",
  name: "Member",
  role: "agent",
  specialties: null,
  openLeads: 0,
  lastAssignedAt: null,
  ...over,
});

describe("pickLeastLoaded", () => {
  it("prefers the fewest open leads, then the least recently assigned", () => {
    const pick = pickLeastLoaded([
      c({ userId: "a", name: "A", openLeads: 3 }),
      c({ userId: "b", name: "B", openLeads: 1, lastAssignedAt: "2026-12-01T10:00:00Z" }),
      c({ userId: "c", name: "C", openLeads: 1, lastAssignedAt: "2026-11-01T10:00:00Z" }),
    ]);
    expect(pick?.userId).toBe("c");
  });

  it("returns null for an empty team", () => {
    expect(pickLeastLoaded([])).toBeNull();
  });
});

describe("parseRoutingChoice", () => {
  const team = [c({ userId: "a", name: "A" }), c({ userId: "b", name: "B" })];

  it("reads the JSON pick", () => {
    expect(parseRoutingChoice('{"member": 2, "reason": "Covers rentals"}', team)).toEqual({
      candidate: team[1],
      reason: "Covers rentals",
    });
  });

  it("accepts a bare number", () => {
    expect(parseRoutingChoice("1", team)?.candidate.userId).toBe("a");
  });

  it("rejects an out-of-range pick", () => {
    expect(parseRoutingChoice('{"member": 5}', team)).toBeNull();
    expect(parseRoutingChoice("nobody", team)).toBeNull();
  });
});

describe("buildRoutingPrompt", () => {
  it("lists every member with their specialties and load", () => {
    const prompt = buildRoutingPrompt([
      c({ name: "Sara", specialties: "Marina rentals, Arabic", openLeads: 2 }),
      c({ name: "Raj" }),
    ]);
    expect(prompt).toContain("1. Sara — specialties: Marina rentals, Arabic — open leads: 2");
    expect(prompt).toContain("2. Raj — specialties: general — open leads: 0");
  });
});
