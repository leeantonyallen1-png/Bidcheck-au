const CHALLENGE_RAN_KEY = "bidcheck_challenge_ran";
const CHALLENGE_START_KEY = "bidcheck_challenge_start";

export function markChallengeStarted(): boolean {
  if (typeof window === "undefined") return false;
  if (sessionStorage.getItem(CHALLENGE_START_KEY) === "1") return false;
  sessionStorage.setItem(CHALLENGE_START_KEY, "1");
  return true;
}

export function markChallengeRan(): void {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(CHALLENGE_RAN_KEY, "1");
}

export function challengeRanThisSession(): boolean {
  if (typeof window === "undefined") return false;
  return sessionStorage.getItem(CHALLENGE_RAN_KEY) === "1";
}
