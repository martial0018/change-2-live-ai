export type CompanionApp = "fbs" | "meridian";

export const INVALID_COMPANION_CODE =
  "This pairing code is invalid, expired, or already used for this app.";
export const INVALID_COMPANION_CREDENTIAL =
  "This app's connection has expired or been revoked. Pair it again from Vantex.";

function storageKey(app: CompanionApp): string {
  return `shared-paper-companion:${app}`;
}

export function getCompanionCredential(app: CompanionApp): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(storageKey(app));
}

export function setCompanionCredential(app: CompanionApp, credential: string): void {
  window.localStorage.setItem(storageKey(app), credential);
}

export function clearCompanionCredential(app: CompanionApp): void {
  window.localStorage.removeItem(storageKey(app));
}
