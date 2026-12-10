import { describe, expect, it } from "vitest";
import { bucketFor } from "./tasks";

describe("bucketFor", () => {
  const now = new Date(2026, 11, 10, 12, 0);
  it("buckets open tasks by due date", () => {
    expect(bucketFor({ status: "open", due_at: new Date(2026, 11, 10, 9).toISOString() }, now)).toBe("overdue");
    expect(bucketFor({ status: "open", due_at: new Date(2026, 11, 10, 18).toISOString() }, now)).toBe("today");
    expect(bucketFor({ status: "open", due_at: new Date(2026, 11, 11, 9).toISOString() }, now)).toBe("upcoming");
  });
  it("puts finished tasks in done", () => {
    expect(bucketFor({ status: "done", due_at: new Date(2026, 11, 1).toISOString() }, now)).toBe("done");
    expect(bucketFor({ status: "cancelled", due_at: new Date(2026, 11, 20).toISOString() }, now)).toBe("done");
  });
});
