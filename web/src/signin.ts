// Staff sign-in. Passwords are typed only on the Amazon Cognito page, never here.
import { useSyncExternalStore } from "react";

const onAws = Boolean(import.meta.env.VITE_API_URL);
const PAGE = (import.meta.env.VITE_SIGNIN_URL ?? (onAws ? "" : `${location.origin}/api`)).replace(/\/$/, "");
const CLIENT = import.meta.env.VITE_SIGNIN_CLIENT ?? "local";
const BACK = `${location.origin}/`;
const TOKEN = "rakt-radar-staff";
const TRIP = "rakt-radar-signin";

export const canSignIn = PAGE !== "";

// Kept for this tab only, so closing it ends the sign-in on this website.
const read = (key: string) => { try { return JSON.parse(sessionStorage.getItem(key) ?? "null"); } catch { return null; } };
const write = (key: string, value: unknown) => {
  try { value === null ? sessionStorage.removeItem(key) : sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* storage is off */ }
};

const watchers = new Set<() => void>();
export const token = (): string | null => {
  const saved = read(TOKEN);
  return saved && saved.until > Date.now() ? saved.token : null;
};
export const forget = () => { write(TOKEN, null); watchers.forEach((f) => f()); };
export const useSignedIn = () => useSyncExternalStore(
  (f) => { watchers.add(f); return () => { watchers.delete(f); }; },
  () => token() !== null,
);

const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));

/** Go to the sign-in page. The random values prove that the answer belongs to this browser. */
export async function signIn() {
  const trip = { state: random(), verifier: random(), hash: location.hash };
  write(TRIP, trip);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(trip.verifier));
  location.assign(`${PAGE}/oauth2/authorize?${new URLSearchParams({
    response_type: "code", client_id: CLIENT, redirect_uri: BACK, scope: "openid", state: trip.state,
    code_challenge: encode(new Uint8Array(digest)), code_challenge_method: "S256",
  })}`);
}

/** Runs once when the website opens. Returns a message if a sign-in did not work. */
export async function finishSignIn(): Promise<string> {
  const q = new URLSearchParams(location.search);
  if (!q.has("state") || !(q.has("code") || q.has("error"))) return "";
  const trip = read(TRIP);
  write(TRIP, null);
  history.replaceState(null, "", `/${trip?.hash ?? ""}`); // take the code out of the address
  const failed = "Sign-in did not work. Please try again.";
  if (!trip || trip.state !== q.get("state") || !q.has("code")) return failed;
  try {
    const res = await fetch(`${PAGE}/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code", client_id: CLIENT, redirect_uri: BACK,
        code: q.get("code")!, code_verifier: trip.verifier,
      }),
    });
    if (!res.ok) return failed;
    const { access_token, expires_in } = await res.json();
    write(TOKEN, { token: access_token, until: Date.now() + expires_in * 1000 });
    return token() ? "" : failed;
  } catch {
    return failed;
  }
}

/** Ends the sign-in here and on the sign-in page, so the next person must sign in again. */
export function signOut() {
  forget();
  location.assign(`${PAGE}/logout?${new URLSearchParams({ client_id: CLIENT, logout_uri: BACK })}`);
}
