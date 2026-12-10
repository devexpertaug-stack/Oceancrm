import type { Task } from "./types";

export type TaskBucket = "overdue" | "today" | "upcoming" | "done";

/** Which tab a follow-up belongs on, relative to `now` (local time). */
export function bucketFor(task: Pick<Task, "status" | "due_at">, now: Date): TaskBucket {
  if (task.status !== "open") return "done";
  const due = new Date(task.due_at);
  if (due < now) return "overdue";
  const tomorrow = new Date(now);
  tomorrow.setHours(0, 0, 0, 0);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return due < tomorrow ? "today" : "upcoming";
}
