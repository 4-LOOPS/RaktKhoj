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
const TRIP = "rakt-radar-signin"; // the trip is always in sessionStorage: it only lives for one redirect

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
  async function signIn(hash = location.hash, signUp = false) {
    const trip = { kind, state: random(), verifier: random(), hash };
    try { sessionStorage.setItem(TRIP, JSON.stringify(trip)); } catch { /* storage is off */ }
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(trip.verifier));
    location.assign(`${PAGE}/${signUp && onAws ? "signup" : "oauth2/authorize"}?${new URLSearchParams({
      response_type: "code", client_id: CLIENT, redirect_uri: BACK, scope: kind === "donor" ? "openid email" : "openid", state: trip.state,
      code_challenge: encode(new Uint8Array(digest)), code_challenge_method: "S256",
    })}`);
  }
  async function finish(code: string, verifier: string): Promise<boolean> {
    const res = await fetch(`${PAGE}/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", client_id: CLIENT, redirect_uri: BACK, code, code_verifier: verifier }),
    });
    if (!res.ok) return false;
    const { access_token, expires_in } = await res.json();
    write(kind, TOKEN, { token: access_token, until: Date.now() + expires_in * 1000 });
    watchers.forEach((f) => f());
    return token() !== null;
  }
  /** Ends the sign-in here and on the sign-in page, so the next person must sign in again. */
  function signOut() {
    forget();
    location.assign(`${PAGE}/logout?${new URLSearchParams({ client_id: CLIENT, logout_uri: BACK })}`);
  }
  return { canSignIn: PAGE !== "", token, forget, useSignedIn, signIn, finish, signOut };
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
  let trip: { kind: "staff" | "donor"; state: string; verifier: string; hash: string } | null = null;
  try { trip = JSON.parse(sessionStorage.getItem(TRIP) ?? "null"); sessionStorage.removeItem(TRIP); } catch { /* storage is off */ }
  history.replaceState(null, "", `/${trip?.hash ?? ""}`); // take the code out of the address
  const failed = "Sign-in did not work. Please try again.";
  if (!trip || trip.state !== q.get("state") || !q.has("code")) return failed;
  try {
    return await (trip.kind === "donor" ? donorAccount : staff).finish(q.get("code")!, trip.verifier) ? "" : failed;
  } catch {
    return failed;
  }
}
