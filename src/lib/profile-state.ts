import { companyProfileToAnalysis, type SavedCompanyProfile } from "./account-profile";
import { loadProfile, normalizeProfile, saveProfile } from "./profile-storage";
import { DEFAULT_PROFILE, type CompanyProfile } from "./types";

export type ProfileSource = "session" | "account" | "local" | "default";

export const SESSION_OVERRIDE_KEY = "bidcheck_profile_session_override";
export const LOCAL_EDIT_KEY = "bidcheck_profile_local_edit";
export const ACCOUNT_PROFILE_KEY = "bidcheck-account-profile";

export type ResolvedProfile = {
  source: ProfileSource;
  profile: CompanyProfile;
};

export function resolveActiveProfile(input: {
  signedIn: boolean;
  sessionOverride: boolean;
  localEdited: boolean;
  localProfile: CompanyProfile | null;
  accountProfile: CompanyProfile | null;
}): ResolvedProfile {
  if (input.sessionOverride && input.localProfile) {
    return { source: "session", profile: input.localProfile };
  }
  if (input.signedIn && input.accountProfile) {
    return { source: "account", profile: input.accountProfile };
  }
  if (input.localEdited && input.localProfile) {
    return { source: "local", profile: input.localProfile };
  }
  return { source: "default", profile: DEFAULT_PROFILE };
}

export function profileSummaryLine(profile: CompanyProfile): string {
  const trade = profile.tradeType === "civil" ? "Civil" : profile.tradeType;
  const location = profile.waBasedStatus === "unknown" || profile.profileUnknown ? "Unknown" : profile.waBased ? "WA" : "Not WA";
  const pl =
    profile.publicLiability === "none"
      ? "No PL"
      : `${profile.publicLiability === "50m" ? "$50M" : profile.publicLiability === "20m" ? "$20M" : "$10M"} PL`;
  const pi =
    profile.professionalIndemnity === "none"
      ? "No PI"
      : `${profile.professionalIndemnity === "10m" ? "$10M+" : profile.professionalIndemnity === "5m" ? "$5M" : "$2M"} PI`;
  const wc = profile.workersComp ? "Workers Comp" : "No Workers Comp";
  return `${trade} · ${location} · ${pl} · ${pi} · ${wc}`;
}

export function profileSourceLabel(source: ProfileSource): string {
  if (source === "session") return "Session override";
  if (source === "account") return "Saved account profile";
  if (source === "local") return "Device profile";
  return "Default sample profile";
}

export function readBrowserProfileState(): {
  sessionOverride: boolean;
  localEdited: boolean;
  localProfile: CompanyProfile | null;
  accountProfile: CompanyProfile | null;
} {
  if (typeof window === "undefined") {
    return { sessionOverride: false, localEdited: false, localProfile: null, accountProfile: null };
  }
  const raw = localStorage.getItem("bidcheck-profile");
  return {
    sessionOverride: localStorage.getItem(SESSION_OVERRIDE_KEY) === "1",
    localEdited: localStorage.getItem(LOCAL_EDIT_KEY) === "1",
    localProfile: raw ? loadProfile() : null,
    accountProfile: readAccountProfile(),
  };
}

export function profileForFreshAnalysis(signedIn: boolean, accountProfile?: CompanyProfile | null): ResolvedProfile {
  if (signedIn && accountProfile) return { source: "account", profile: accountProfile };
  return { source: "default", profile: DEFAULT_PROFILE };
}

export function resolveBrowserProfile(signedIn: boolean, accountProfile?: CompanyProfile | null): ResolvedProfile {
  const state = readBrowserProfileState();
  return resolveActiveProfile({
    signedIn,
    sessionOverride: state.sessionOverride,
    localEdited: state.localEdited,
    localProfile: state.localProfile,
    accountProfile: accountProfile ?? state.accountProfile,
  });
}

export function markSessionOverride(profile: CompanyProfile, signedIn: boolean): void {
  saveProfile(profile);
  if (signedIn) localStorage.setItem(SESSION_OVERRIDE_KEY, "1");
  else localStorage.setItem(LOCAL_EDIT_KEY, "1");
}

export function cacheAccountProfile(profile: CompanyProfile | SavedCompanyProfile): void {
  const analysis = "plLimit" in profile ? companyProfileToAnalysis(profile) : profile;
  localStorage.setItem(ACCOUNT_PROFILE_KEY, JSON.stringify(analysis));
}

export function clearSessionOverride(): void {
  localStorage.removeItem(SESSION_OVERRIDE_KEY);
}

export function applyAccountProfile(profile: CompanyProfile): void {
  clearSessionOverride();
  cacheAccountProfile(profile);
  saveProfile(profile);
}

export function clearAccountTiedState(): void {
  localStorage.removeItem(SESSION_OVERRIDE_KEY);
  localStorage.removeItem(ACCOUNT_PROFILE_KEY);
}

function readAccountProfile(): CompanyProfile | null {
  try {
    const raw = localStorage.getItem(ACCOUNT_PROFILE_KEY);
    if (!raw) return null;
    return normalizeProfile(JSON.parse(raw) as Record<string, unknown>);
  } catch {
    return null;
  }
}
