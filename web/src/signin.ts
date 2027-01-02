// Sign-in for hospital staff and for donors. Passwords are typed only on the Amazon Cognito page, never here.
// Each has its own Cognito user pool; on this computer both use the practice sign-in page.
import { useSyncExternalStore } from "react";

const onAws = Boolean(import.meta.env.VITE_API_URL);
const BACK = `${location.origin}/`;

// Kept for this tab only for staff, so closing it ends the sign-in. Donors stay signed in on their own device.
const store = (kind: "staff" | "donor") => (kind === "staff" ? sessionStorage : localStorage);
const read = (kind: "staff" | "donor", key: string) => { try { return JSON.parse(store(kind).getItem(key) ?? "null"); } catch { return null; } };
const write = (kind: "staff" | "donor", key: string, value: unknown) => {
  try { value === null ? store(kind).removeItem(key) : store(kind).setItem(key, JSON.stringify(value)); } catch { /* storage is off */ }
};
// One sign-in trip per random "state". Kept in localStorage, so it still matches when Amazon's page comes back in another
// tab (for example after confirming the email on a phone). It holds no password or token, and is removed when used.
const TRIP = "rakt-radar-signin:";
const TRIP_HOURS = 1;
type Trip = { kind: "staff" | "donor"; state: string; verifier: string; hash: string; at: number };
function saveTrip(trip: Trip) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) { // forget old, unfinished trips
      const key = localStorage.key(i);
      if (key?.startsWith(TRIP) && (JSON.parse(localStorage.getItem(key) ?? "{}").at ?? 0) < Date.now() - TRIP_HOURS * 3600e3) localStorage.removeItem(key);
    }
    localStorage.setItem(TRIP + trip.state, JSON.stringify(trip));
  } catch { /* storage is off */ }
}
function takeTrip(state: string | null): Trip | null {
  if (!state) return null;
  try {
    const trip = JSON.parse(localStorage.getItem(TRIP + state) ?? "null");
    localStorage.removeItem(TRIP + state);
    return trip && trip.at > Date.now() - TRIP_HOURS * 3600e3 ? trip : null;
  } catch { return null; }
}

const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));

function account(kind: "staff" | "donor") {
  const env = kind === "staff"
    ? { page: import.meta.env.VITE_SIGNIN_URL, client: import.meta.env.VITE_SIGNIN_CLIENT, local: "local" }
    : { page: import.meta.env.VITE_DONOR_SIGNIN_URL, client: import.meta.env.VITE_DONOR_CLIENT, local: "local-donor" };
  const PAGE = (env.page ?? (onAws ? "" : `${location.origin}/api`)).replace(/\/$/, "");
  const CLIENT = env.client ?? env.local;
  const TOKEN = `rakt-radar-${kind}`;
  const watchers = new Set<() => void>();
  const token = (): string | null => {
    const saved = read(kind, TOKEN);
    return saved && saved.until > Date.now() ? saved.token : null;
  };
  const forget = () => { write(kind, TOKEN, null); watchers.forEach((f) => f()); };
  const useSignedIn = () => useSyncExternalStore(
    (f) => { watchers.add(f); return () => { watchers.delete(f); }; },
    () => token() !== null,
  );
  /** Go to the sign-in page. The random values prove that the answer belongs to this browser. */
  const googleEnabled = kind === "donor" && onAws && !!PAGE && import.meta.env.VITE_DONOR_GOOGLE === "true";
  async function signIn(hash = location.hash, signUp = false, google = false) {
    if (google && (!googleEnabled || signUp)) throw new Error("Google sign-in is unavailable.");
    const trip: Trip = { kind, state: random(), verifier: random(), hash, at: Date.now() };
    saveTrip(trip);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(trip.verifier));
    location.assign(`${PAGE}/${signUp && onAws ? "signup" : "oauth2/authorize"}?${new URLSearchParams({
      response_type: "code", client_id: CLIENT, redirect_uri: BACK, scope: kind === "donor" ? "openid email" : "openid", state: trip.state,
      code_challenge: encode(new Uint8Array(digest)), code_challenge_method: "S256",
      ...(google ? { identity_provider: "Google" } : {}),
    })}`);
  }
  async function finish(code: string, verifier: string): Promise<string> {
    const res = await fetch(`${PAGE}/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", client_id: CLIENT, redirect_uri: BACK, code, code_verifier: verifier }),
    });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: "" }));
      return error === "invalid_grant" ? "this sign-in link was already used or has expired" : `the sign-in service answered ${res.status}${error ? ` (${error})` : ""}`;
    }
    const { access_token, expires_in } = await res.json();
    write(kind, TOKEN, { token: access_token, until: Date.now() + expires_in * 1000 });
    watchers.forEach((f) => f());
    return token() !== null ? "" : "this browser could not save the sign-in (is private browsing blocking storage?)";
  }
  /** Ends the sign-in here and on the sign-in page, so the next person must sign in again. */
  function signOut() {
    forget();
    location.assign(`${PAGE}/logout?${new URLSearchParams({ client_id: CLIENT, logout_uri: BACK })}`);
  }
  return { canSignIn: PAGE !== "", googleEnabled, googleSignIn: () => signIn(location.hash, false, true), token, forget, useSignedIn, signIn, finish, signOut };
}

export const staff = account("staff");
export const donorAccount = account("donor");

// The staff names the rest of the website already uses.
export const canSignIn = staff.canSignIn;
export const token = staff.token;
export const forget = staff.forget;
export const useSignedIn = staff.useSignedIn;
export const signIn = () => staff.signIn();
export const signOut = staff.signOut;

/** Runs once when the website opens. Returns a message if a sign-in did not work. */
export async function finishSignIn(): Promise<string> {
  const q = new URLSearchParams(location.search);
  if (!q.has("state") || !(q.has("code") || q.has("error"))) return "";
  const trip = takeTrip(q.get("state"));
  history.replaceState(null, "", `/${trip?.hash ?? ""}`); // take the code out of the address
  // Say why, so the person (and we) know what to do next. No code, token or email is shown.
  const failed = (why: string) => `Sign-in did not work: ${why}. Please press Sign in again.`;
  if (q.has("error")) return failed(q.get("error_description") || q.get("error") || "the sign-in page returned an error");
  if (!trip) return failed("this sign-in was started in another browser, or more than an hour ago");
  try {
    const problem = await (trip.kind === "donor" ? donorAccount : staff).finish(q.get("code")!, trip.verifier);
    return problem ? failed(problem) : "";
  } catch {
    return failed("the sign-in service could not be reached");
  }
}
