import { createSignal } from "solid-js";

const KEY = "verbatim:invite";
const JOIN_PATH = /^\/join\/([A-Za-z0-9]{6})\/?$/;

/**
 * Sign-in always lands on `/`, so the code from an invite link is kept in
 * session storage across the Google round trip.
 */
function storedInvite(): string | null {
  const fromPath = JOIN_PATH.exec(location.pathname)?.[1]?.toUpperCase();
  if (!fromPath) return sessionStorage.getItem(KEY);
  sessionStorage.setItem(KEY, fromPath);
  return fromPath;
}

const [pendingInvite, setPendingInvite] = createSignal(storedInvite());

/** The code of the invite link this person followed and has not answered yet. */
export { pendingInvite };

export function clearInvite(): void {
  sessionStorage.removeItem(KEY);
  setPendingInvite(null);
}

export const isJoinPath = (path: string) => JOIN_PATH.test(path);

export const inviteLink = (code: string) => `${location.origin}/join/${code}`;
