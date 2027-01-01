export const workspace = (run: string) => /^w_[\w-]{16}$/.test(run);
export const baseFor = (run: string) => `#/${workspace(run) ? "roles" : "d"}/${run}`;
export const familyPath = (run: string) => `/${workspace(run) ? "family" : "runs"}/${run}`;

export function profile(run: string): string | null {
  try { return sessionStorage.getItem("rakt-donor-" + run); } catch { return null; }
}
export function rememberProfile(run: string, code: string | null) {
  if (!workspace(run)) return;
  try {
    if (code) sessionStorage.setItem("rakt-donor-" + run, code);
    else sessionStorage.removeItem("rakt-donor-" + run);
  } catch { /* The donor's existing private profile link still works. */ }
}
