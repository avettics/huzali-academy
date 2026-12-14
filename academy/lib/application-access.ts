/*
 * The applicant's access token, kept in this tab's session storage only:
 * never in a cookie, a URL path or a query string. Links sent later by
 * email carry it in the URL fragment (#t=…), which browsers never send to
 * servers or analytics; the status page moves it here and clears the
 * address bar.
 */
const KEY = "huzali.applicationAccess";
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function saveApplicationAccess(token: string) {
  try {
    sessionStorage.setItem(KEY, token);
  } catch {
    // Storage unavailable (private mode limits): the page still has the token in memory.
  }
}

export function readApplicationAccess(): string | null {
  if (typeof window === "undefined") return null;
  const fromLink = new URLSearchParams(window.location.hash.slice(1)).get("t");
  if (fromLink && TOKEN.test(fromLink)) {
    saveApplicationAccess(fromLink);
    window.history.replaceState(null, "", window.location.pathname);
    return fromLink;
  }
  try {
    const stored = sessionStorage.getItem(KEY);
    return stored && TOKEN.test(stored) ? stored : null;
  } catch {
    return null;
  }
}

export function clearApplicationAccess() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
