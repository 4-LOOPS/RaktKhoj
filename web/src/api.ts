import { useCallback, useEffect, useState } from "react";
import { forget, token } from "./signin";

export type Group = "O+" | "O-" | "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-";
export type Status = "waiting" | "asking" | "enough" | "none_left" | "closed" | "cancelled";

export interface RequestSummary {
  id: string; group: Group; units: number; target: number; accepted: number; donated: number;
  status: Status; wave: number; radius: number | null; nextCheckAt: string | null;
  neededBy: string; giveBy: string | null; createdAt: string; waitSeconds: number;
  hospital: { id: string; name: string; phone: string };
  counts: { asked: number; waiting: number; cannot: number; failed: number };
}
export interface Spot { km: number; direction: number }
export interface Coming extends Spot { donorId: string; name: string | null; group: Group; outcome: "donated" | "no-show" | "withdrew" | null; onWay: boolean;
  levels?: { haemoglobin?: number; platelets?: number; wbc?: number } | null; certificate?: boolean; groupUnsure?: boolean }
export interface RequestDetail extends RequestSummary {
  coming: Coming[]; waiting: Spot[]; events: { at: string; text: string; kind: "info" | "good" | "stop" }[];
  staffOnly: boolean; canManage: boolean;
}
export interface Overview { hospitals: { id: string; name: string; phone: string }[]; requests: RequestSummary[]; staffOnly: boolean; staffAt: string[] | null;
  bridges: { id: string; group: Group; hospital: string }[] }
export type AlertState = "open" | "yes" | "no" | "resting" | "late" | "ended" | "donated" | "no-show" | "withdrew";
export interface AlertView {
  demo: boolean; state: AlertState; name: string; donorGroup: Group; group: Group; units: number;
  hospital: { name: string; phone: string }; km: number; neededBy: string; requestStatus: Status;
  restUntil: string | null; today: string; giveBy: string | null; giveFrom: string | null; onWay: boolean; settledOn: string | null;
}
export interface ChatView extends AlertView {
  step: "start" | "group" | "weight" | "recent" | "illness" | "levels" | "certificate" | "end";
  log: { step: string; said: string }[]; end: string | null; restDays: number; haemoglobin: number | null;
}
export interface InboxMessage {
  code: string; name: string; group: Group; km: number; sentAt: string; need: Group; hospital: string;
  state: "open" | "yes" | "no" | "resting" | "late";
}
export interface DonorRow {
  id: string; name: string; group: Group; km: number; missed: number; joined: boolean;
  reason: { code: string; text: string; until?: string } | null;
}
export interface DonorList { group: Group | null; donors: DonorRow[] }

export interface Me {
  run: string; name: string; group: Group; maxKm: number; paused: boolean; regular: boolean; telegram: "on" | "off" | null;
  reason: { code: string; text: string } | null; restUntil: string | null;
  messages: { code: string; group: Group; hospital: string; said: "yes" | null }[];
  turns: { bridgeId: string; date: string; giveBy: string; hospital: string }[];
}
export interface Person { id: string; name: string }
export interface Turn {
  date: string; giveBy: string; done: boolean; next: boolean; donor: Person | null; backup: Person | null;
  request: { id: string; status: Status } | null; canAsk: boolean;
}
export interface Bridge {
  id: string; group: Group; hospital: string; everyDays: number; atLeast: number; turns: Turn[]; canAdd: Person[];
  members: { id: string; name: string; km: number; joined: boolean; turnOn: string | null; away: string | null; restUntil: string | null }[];
}
export interface Results {
  waitSeconds: number; bridges: number; bridgeTurnsDone: number;
  totals: { asked: number; saidYes: number; came: number; didNotCome: number };
  requests: { id: string; group: Group; units: number; hospital: string; status: Status; asked: number; saidYes: number;
    came: number; didNotCome: number; firstYes: number | null; enough: number | null }[];
}

const BASE = (import.meta.env.VITE_API_URL ?? "/api").replace(/\/$/, "");

const WAIT_MS = 20_000;

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function call<T>(path: string, body?: unknown): Promise<T> {
  // Signed-in staff use the same addresses with /staff in front, where the sign-in is checked.
  const pass = path.startsWith("/runs/") ? token() : null;
  const headers: Record<string, string> = {};
  if (pass) headers.authorization = `Bearer ${pass}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  let res: Response;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), WAIT_MS);
  try {
    res = await fetch(BASE + (pass ? "/staff" : "") + path, {
      headers, signal: stop.signal, ...(body !== undefined && { method: "POST", body: JSON.stringify(body) }),
    });
  } catch {
    clearTimeout(timer);
    throw new Error(stop.signal.aborted
      ? "The internet is very slow, so we stopped waiting. Please try again."
      : "Cannot connect. Check your internet and try again.");
  }
  const data = await res.json().catch(() => null);
  clearTimeout(timer);
  if (res.status === 401 && pass) {
    forget();
    throw new ApiError(401, "Your sign-in has ended. Please sign in again.");
  }
  if (!res.ok || data === null) throw new ApiError(res.status, data?.error ?? "Something went wrong. Please try again.");
  return data as T;
}

/** Sent with a form, so trying again after a lost connection does not save it twice. */
export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Load data, and keep it fresh every `every` ms while the page is visible. */
export function useData<T>(path: string, every = 0) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string; status?: number }>({ path });
  const [turn, setTurn] = useState(0);
  const reload = useCallback(() => setTurn((t) => t + 1), []);

  useEffect(() => {
    let live = true;
    let timer = 0;
    const load = async (first = false) => {
      if (first || !document.hidden) {
        try {
          const data = await call<T>(path);
          if (live) setState({ path, data });
        } catch (e) {
          if (live) setState((s) => ({ path, data: s.path === path ? s.data : undefined, error: (e as Error).message, status: (e as ApiError).status }));
        }
      }
      if (live && every) timer = window.setTimeout(() => load(), every);
    };
    load(true);
    return () => { live = false; clearTimeout(timer); };
  }, [path, every, turn]);

  const fresh = state.path === path;
  return { data: fresh ? state.data : undefined, error: fresh ? state.error : undefined, status: fresh ? state.status : undefined, reload };
}

/** Run an action once at a time, and keep its error message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await action(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return { busy, error, run };
}
