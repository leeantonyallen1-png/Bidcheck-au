export type ActionStatus = "open" | "in_progress" | "resolved" | "not_applicable";

export type TrackedAction = {
  id: string;
  title: string;
  owner: string;
  status: ActionStatus;
  note: string;
};

const STATUSES = new Set<ActionStatus>(["open", "in_progress", "resolved", "not_applicable"]);

export function seedActions(items: Array<{ id: string; title: string }>, saved: Record<string, Partial<TrackedAction>> = {}): TrackedAction[] {
  return items.map((item) => {
    const current = saved[item.id] ?? {};
    const status = STATUSES.has(current.status as ActionStatus) ? (current.status as ActionStatus) : "open";
    return {
      id: item.id,
      title: item.title,
      owner: String(current.owner ?? "").slice(0, 120),
      status,
      note: String(current.note ?? "").slice(0, 400),
    };
  });
}

export function actionProgress(actions: TrackedAction[]): { done: number; total: number; label: string } {
  const total = actions.length;
  const done = actions.filter((item) => item.status === "resolved" || item.status === "not_applicable").length;
  return { done, total, label: total ? `${done} of ${total} actions closed` : "No actions yet" };
}
