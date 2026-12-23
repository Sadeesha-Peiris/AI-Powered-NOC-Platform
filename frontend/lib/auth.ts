// Client-side authentication: sign-in, access-token refresh and authenticated fetch.
//
// Two modes:
// - Demo (default): no backend. Accounts come from browser storage and tokens are simulated,
//   with the same 5-minute access / 24-hour refresh lifetimes the backend will use.
// - Backend: set NEXT_PUBLIC_API_URL. Expected contract (Supun's auth API):
//     POST /api/auth/login    { email, password } -> { accessToken, expiresIn, user }
//                             and sets the refresh token as an httpOnly cookie
//     POST /api/auth/refresh  (refresh cookie)    -> { accessToken, expiresIn, user }
//     POST /api/auth/logout   (refresh cookie)    -> 204
//   user = { id, name, email, role: "admin" | "engineer" | "viewer", tenantId }
//
// Access tokens live only in memory and browser storage for this tab or device. The refresh
// token is never readable by scripts in backend mode.
import type { Account, Role } from "./demo";

export const apiUrl = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");
export const demoMode = !apiUrl;
export const demoPassword = "innovera-demo";
export const sessionKey = "innovera-session";
const accessDuration = 5 * 60 * 1000;
const refreshDuration = 24 * 60 * 60 * 1000;
const refreshMargin = 30 * 1000;

export type SessionUser = { id: string; name: string; email: string; role: Role };

export type Session = {
  user: SessionUser;
  accessToken: string;
  remember: boolean;
  accessExpiresAt: number;
  refreshExpiresAt: number;
};

export type SignInResult = { session: Session; error?: undefined } | { session?: undefined; error: string };

export class AuthError extends Error {}

const roleSet = new Set<Role>(["admin", "engineer", "viewer"]);

function demoToken() {
  return `demo.${crypto.randomUUID()}`;
}

function toUser(account: Account): SessionUser {
  return { id: account.id, name: account.name, email: account.email, role: account.role };
}

function fromResponse(body: unknown, remember: boolean): Session {
  const data = body as { accessToken?: unknown; expiresIn?: unknown; user?: Partial<SessionUser> };
  const user = data?.user;
  if (typeof data?.accessToken !== "string" || typeof data.expiresIn !== "number" || !user ||
    typeof user.id !== "string" || typeof user.email !== "string" || !roleSet.has(user.role as Role)) {
    throw new AuthError("The sign-in service returned an unexpected response.");
  }
  const now = Date.now();
  return {
    user: { id: user.id, email: user.email, name: user.name ?? user.email, role: user.role as Role },
    accessToken: data.accessToken, remember,
    accessExpiresAt: now + data.expiresIn * 1000,
    refreshExpiresAt: now + refreshDuration,
  };
}

async function post(path: string, body?: unknown) {
  return fetch(`${apiUrl}${path}`, {
    method: "POST", credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

export async function signIn(accounts: Account[], email: string, password: string, remember: boolean): Promise<SignInResult> {
  const normalized = email.trim().toLowerCase();
  if (demoMode) {
    const account = accounts.find((item) => item.email === normalized);
    if (!account?.active || password !== demoPassword) return { error: "Enter a valid email and password for an active account." };
    const now = Date.now();
    return { session: { user: toUser(account), accessToken: demoToken(), remember, accessExpiresAt: now + accessDuration, refreshExpiresAt: now + refreshDuration } };
  }
  try {
    const response = await post("/api/auth/login", { email: normalized, password });
    if (response.status === 401 || response.status === 403) return { error: "Enter a valid email and password for an active account." };
    if (!response.ok) return { error: "Sign-in is unavailable right now. Try again in a moment." };
    return { session: fromResponse(await response.json(), remember) };
  } catch {
    return { error: "The sign-in service cannot be reached. Check your connection and try again." };
  }
}

/** Returns a session with a valid access token, the same session if still valid, or null if it can no longer be renewed. */
export async function refreshSession(session: Session, accounts?: Account[], now = Date.now()): Promise<Session | null> {
  if (now >= session.refreshExpiresAt) return null;
  if (now < session.accessExpiresAt - refreshMargin) return session;
  if (demoMode) {
    const account = accounts?.find((item) => item.id === session.user.id);
    if (accounts && !account?.active) return null;
    return {
      ...session, user: account ? toUser(account) : session.user, accessToken: demoToken(),
      accessExpiresAt: Math.min(now + accessDuration, session.refreshExpiresAt),
    };
  }
  try {
    const response = await post("/api/auth/refresh");
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new AuthError("Token refresh failed.");
    return { ...fromResponse(await response.json(), session.remember), refreshExpiresAt: session.refreshExpiresAt };
  } catch (error) {
    if (error instanceof AuthError) throw error;
    // Network failure: keep the session until the access token actually expires.
    if (now < session.accessExpiresAt) return session;
    throw new AuthError("The sign-in service cannot be reached.");
  }
}

export async function signOut() {
  writeSession(null);
  if (!demoMode) {
    try { await post("/api/auth/logout"); } catch {}
  }
}

export function readSession(): Session | null {
  try {
    const saved = sessionStorage.getItem(sessionKey) ?? localStorage.getItem(sessionKey);
    if (!saved) return null;
    const parsed = JSON.parse(saved) as Session;
    if (!parsed?.user || typeof parsed.user.id !== "string" || !roleSet.has(parsed.user.role) || typeof parsed.accessToken !== "string" ||
      typeof parsed.remember !== "boolean" || !Number.isFinite(parsed.accessExpiresAt) || !Number.isFinite(parsed.refreshExpiresAt)) return null;
    if (demoMode !== parsed.accessToken.startsWith("demo.")) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeSession(session: Session | null) {
  try {
    if (session) {
      const target = session.remember ? localStorage : sessionStorage;
      const other = session.remember ? sessionStorage : localStorage;
      target.setItem(sessionKey, JSON.stringify(session));
      other.removeItem(sessionKey);
    } else {
      sessionStorage.removeItem(sessionKey);
      localStorage.removeItem(sessionKey);
    }
  } catch {}
}

let pendingRefresh: Promise<Session | null> | null = null;

/** One refresh at a time, shared by every caller that needs a fresh token. */
export function refreshOnce(session: Session, accounts?: Account[], force = false) {
  if (!pendingRefresh) {
    const target = force ? { ...session, accessExpiresAt: 0 } : session;
    pendingRefresh = refreshSession(target, accounts).then((next) => {
      writeSession(next);
      return next;
    }).finally(() => { pendingRefresh = null; });
  }
  return pendingRefresh;
}

/**
 * fetch() for the backend API with the access token attached. Refreshes the token shortly
 * before it expires and retries once after a 401. Throws AuthError when the session has ended.
 */
export async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (demoMode) throw new Error("authFetch needs NEXT_PUBLIC_API_URL; the portal is running on demo data.");
  let session = readSession();
  if (!session) throw new AuthError("Not signed in.");
  session = await refreshOnce(session);
  if (!session) throw new AuthError("Your session ended.");
  const send = (token: string) => fetch(`${apiUrl}${path}`, {
    ...init, credentials: "include",
    headers: { ...init.headers, Authorization: `Bearer ${token}` },
  });
  let response = await send(session.accessToken);
  if (response.status === 401) {
    session = await refreshOnce(session, undefined, true);
    if (!session) throw new AuthError("Your session ended.");
    response = await send(session.accessToken);
  }
  return response;
}
