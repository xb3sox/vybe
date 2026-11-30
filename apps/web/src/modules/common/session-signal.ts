/**
 * "The session changed" (sign-in, sign-out, 2FA done), across tabs and within this tab.
 * Dependency-free on purpose: the guest shell listens to it (see `viewer.tsx`) without the
 * auth client, and the auth client announces it (see `lib/auth/client.ts`).
 *
 * Other tabs hear it through the `storage` event; better-auth's own cross-tab key
 * (`better-auth.message`, written on sign-out and profile updates) counts as well.
 */
export const SESSION_SIGNAL_KEY = "vybe:session-changed";
const AUTH_CLIENT_KEY = "better-auth.message";
const SAME_TAB_EVENT = "vybe:session-changed";

export const announceSessionChange = () => {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SESSION_SIGNAL_KEY, String(Date.now()));
  } catch {
    /* Storage blocked (private mode): other tabs refresh on their next navigation. */
  }
  window.dispatchEvent(new Event(SAME_TAB_EVENT));
};

const readSignal = () => {
  try {
    return localStorage.getItem(SESSION_SIGNAL_KEY);
  } catch {
    return null;
  }
};

/**
 * Calls `onChange` when the session changes in this tab or another one, and when the tab
 * comes back into view after a change it missed (a frozen or discarded background tab).
 */
export const subscribeToSessionChange = (onChange: () => void) => {
  let seen = readSignal();

  const fire = () => {
    seen = readSignal();
    onChange();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === SESSION_SIGNAL_KEY || event.key === AUTH_CLIENT_KEY) {
      fire();
    }
  };
  const onVisible = () => {
    if (document.visibilityState === "visible" && readSignal() !== seen) fire();
  };

  window.addEventListener("storage", onStorage);
  window.addEventListener(SAME_TAB_EVENT, fire);
  document.addEventListener("visibilitychange", onVisible);

  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(SAME_TAB_EVENT, fire);
    document.removeEventListener("visibilitychange", onVisible);
  };
};
