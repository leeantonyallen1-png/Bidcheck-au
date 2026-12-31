import { isoDateFromValue } from "./normalised-date";
import type { AnalysisReport, ScheduleItem } from "./types";

export type ScheduleTrackState = {
  done: boolean;
  owner: string;
  dueDate: string;
};

export type TrackedSchedule = ScheduleItem & ScheduleTrackState & {
  custom?: boolean;
  suggestedOwner?: string | null;
  suggestedDueDate?: string | null;
  dueTime?: string | null;
  dueTimezone?: string | null;
};

export type ScheduleTracker = {
  states: Record<string, ScheduleTrackState>;
  custom: ScheduleItem[];
};

export function scheduleTrackerKey(reportId: string): string {
  return `bidcheck-schedules:${reportId}`;
}

export function emptyTrackState(): ScheduleTrackState {
  return { done: false, owner: "", dueDate: "" };
}

export function loadScheduleTracker(reportId: string): ScheduleTracker {
  if (typeof window === "undefined") return { states: {}, custom: [] };
  try {
    const raw = localStorage.getItem(scheduleTrackerKey(reportId));
    if (!raw) return migrateLegacyChecks(reportId);
    const parsed = JSON.parse(raw) as Partial<ScheduleTracker> & Record<string, unknown>;
    if (parsed && typeof parsed === "object" && ("states" in parsed || "custom" in parsed)) {
      return {
        states: normalizeStates(parsed.states),
        custom: Array.isArray(parsed.custom) ? parsed.custom.filter(isScheduleItem) : [],
      };
    }
    return migrateLegacyChecks(reportId, parsed);
  } catch {
    return { states: {}, custom: [] };
  }
}

export function saveScheduleTracker(reportId: string, tracker: ScheduleTracker): void {
  localStorage.setItem(scheduleTrackerKey(reportId), JSON.stringify(tracker));
}

export function trackedSchedules(report: AnalysisReport, tracker: ScheduleTracker): TrackedSchedule[] {
  const closing = report.dates.find((date) => date.id === "closing");
  const suggestedDue = isoDateFromValue(closing?.value ?? "");
  return [...report.schedules, ...tracker.custom].map((item) => {
    const state = tracker.states[item.id] ?? emptyTrackState();
    return {
      ...item,
      ...state,
      owner: state.owner,
      dueDate: item.requiredStatus === "optional" ? state.dueDate : state.dueDate || suggestedDue,
      dueTime: closing?.time ?? null,
      dueTimezone: closing?.timezone ?? report.timezoneLabel ?? null,
      suggestedOwner: item.requiredStatus === "optional" || state.owner ? null : "Estimator",
      suggestedDueDate: item.requiredStatus === "optional" || state.dueDate ? null : suggestedDue || null,
      custom: tracker.custom.some((custom) => custom.id === item.id),
    };
  });
}

function migrateLegacyChecks(reportId: string, parsed?: Record<string, unknown>): ScheduleTracker {
  const legacyRaw = parsed ?? safeParse(localStorage.getItem(scheduleTrackerKey(reportId)));
  const states: Record<string, ScheduleTrackState> = {};
  if (legacyRaw && typeof legacyRaw === "object") {
    for (const [id, value] of Object.entries(legacyRaw)) {
      if (typeof value === "boolean") states[id] = { done: value, owner: "", dueDate: "" };
    }
  }
  return { states, custom: [] };
}

function normalizeStates(input: unknown): Record<string, ScheduleTrackState> {
  if (!input || typeof input !== "object") return {};
  const states: Record<string, ScheduleTrackState> = {};
  for (const [id, value] of Object.entries(input as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const row = value as Partial<ScheduleTrackState>;
    states[id] = {
      done: Boolean(row.done),
      owner: typeof row.owner === "string" ? row.owner : "",
      dueDate: typeof row.dueDate === "string" ? row.dueDate : "",
    };
  }
  return states;
}

function isScheduleItem(value: unknown): value is ScheduleItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<ScheduleItem>;
  return typeof item.id === "string" && typeof item.name === "string";
}

function safeParse(raw: string | null): Record<string, unknown> | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}
