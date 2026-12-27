"use client";

// Portal shell: session handling, role-based route guards, navigation, real-time feed and page routing.
import { Devices } from "./pages/devices";
import { Server, RadioTower } from "lucide-react";
import { Collectors } from "./pages/collectors";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity, BarChart3, Bell, Building2, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, FileText, LayoutDashboard, LogOut, Menu, Moon,
  ShieldAlert, Siren, Sparkles, Sun, Users, type LucideIcon,
} from "lucide-react";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { demoData, roles, type Account, type AdminData, type Role } from "../lib/demo";
import { createDemoOps, opsVersion, type Incident, type OpsData } from "../lib/ops";
import { can as roleCan, type Permission } from "../lib/permissions";
import { demoMode, demoPassword, readSession, refreshOnce, sessionKey, signIn, signOut, writeSession, type Session } from "../lib/auth";
import { PortalContext, type IncidentChange, type NewIncident, type Portal } from "./portal";
import { Button, Panel } from "./ui";
import { Dashboard } from "./pages/live-dashboard";
import { Monitoring } from "./pages/monitoring";
import { AlertAnalysis } from "./pages/alert-analysis";
import { Accounts, TenantSettings } from "./pages/admin";

type NavItem = { path: string; section: string; title: string; icon: LucideIcon; permission: Permission; description: string; render: () => ReactNode };

const nav: NavItem[] = [
  { path: "/dashboard", section: "Overview", title: "Dashboard", icon: LayoutDashboard, permission: "dashboard.view", description: "", render: () => <Dashboard /> },
  { path: "/monitoring", section: "Overview", title: "Network monitoring", icon: Activity, permission: "monitoring.view", description: "Network availability, traffic, and system performance", render: () => <Monitoring /> },
  {
  path: "/devices",
  section: "Overview",
  title: "Device Inventory",
  icon: Server,
  permission: "devices.view",
  description: "Manage devices and monitor their availability",
  render: () => <Devices />
},
  { path: "/alerts", section: "Operations", title: "Alerts", icon: Siren, permission: "alerts.view", description: "", render: () => <UnderDevelopment /> },
  {
    path: "/alert-analysis", section: "Operations", title: "AI alert analysis", icon: Sparkles, permission: "alerts.view",
    description: "Investigate alerts with the AI assistant",
    render: () => <Suspense fallback={<div className="noc-under-development">Loading alert analysis...</div>}><AlertAnalysis /></Suspense>,
  },
  { path: "/incidents", section: "Operations", title: "Incidents", icon: ShieldAlert, permission: "incidents.view", description: "", render: () => <UnderDevelopment /> },
  { path: "/sla", section: "Reporting", title: "Uptime and SLA", icon: BarChart3, permission: "sla.view", description: "", render: () => <UnderDevelopment /> },
  { path: "/reports", section: "Reporting", title: "Reports", icon: FileText, permission: "reports.view", description: "", render: () => <UnderDevelopment /> },
  { path: "/users", section: "Administration", title: "Users and roles", icon: Users, permission: "users.manage", description: "Create accounts, assign roles, and manage access", render: () => <Accounts /> },
  { path: "/collectors", section: "Administration", title: "Collectors", icon: RadioTower, permission: "collectors.manage", description: "Register and manage monitoring collectors", render: () => <Collectors /> },
  { path: "/tenant-settings", section: "Administration", title: "Tenant settings", icon: Building2, permission: "tenant.manage", description: "Set the tenant name, admin contact, and time zone", render: () => <TenantSettings /> },
  { path: "/notifications", section: "Administration", title: "Notification settings", icon: Bell, permission: "notifications.manage", description: "", render: () => <UnderDevelopment /> },
  { path: "/notification-log", section: "Administration", title: "Notification log", icon: ClipboardList, permission: "notifications.manage", description: "", render: () => <UnderDevelopment /> },
];

const dashboardHeading: Record<Role, { title: string; description: string }> = {
  admin: { title: "Operations overview", description: "Device availability, service checks, and collector health" },
  engineer: { title: "Engineer dashboard", description: "Live device and service checks requiring attention" },
  viewer: { title: "Executive dashboard", description: "Current infrastructure health and monitoring coverage" },
};

const dataKey = "innovera-admin-data";
const opsKey = "innovera-ops-data";

function loadData(): AdminData {
  try {
    const saved = localStorage.getItem(dataKey);
    if (saved) return JSON.parse(saved) as AdminData;
  } catch {}
  return demoData;
}

function loadOps(): OpsData {
  try {
    const saved = JSON.parse(localStorage.getItem(opsKey) ?? "null") as OpsData | null;
    if (saved?.version === opsVersion && Array.isArray(saved.alerts)) return saved;
  } catch {}
  return createDemoOps();
}

function Brand() {
  return <div className="brand"><span>Innovera <b>NOC</b></span></div>;
}

export function Workspace() {
  const path = usePathname();
  const router = useRouter();
  const [data, setData] = useState(demoData);
  const [ops, setOps] = useState<OpsData | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [light, setLight] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [notice, setNotice] = useState("");
  const [loginMessage, setLoginMessage] = useState("");
  const page = nav.find((item) => item.path === path);

  // In demo mode the account record is the source of truth, so role changes and deactivation apply at once.
  const account = session ? data.accounts.find((item) => item.id === session.user.id) : undefined;
  const user = session && (demoMode ? (account?.active ? { ...session.user, role: account.role, name: account.name, email: account.email } : null) : session.user);
  const authenticated = Boolean(user && session && session.refreshExpiresAt > Date.now());

  useEffect(() => {
    setData(loadData());
    setOps(loadOps());
    setSession(readSession());
    setLight(document.documentElement.dataset.theme === "light");
    try { setSidebarCollapsed(localStorage.getItem("innovera-sidebar-collapsed") === "true"); } catch {}
    setReady(true);
    function sync(event: StorageEvent) {
      if (event.key === dataKey) setData(loadData());
      if (event.key === opsKey) setOps(loadOps());
      if (event.key === sessionKey) setSession(readSession());
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  useEffect(() => {
    if (!ops) return;
    try { localStorage.setItem(opsKey, JSON.stringify(ops)); } catch {}
  }, [ops]);

  // Token refresh: renew shortly before the access token expires, and when the tab regains focus.
  useEffect(() => {
    if (!session || !ready) return;
    let cancelled = false;
    async function renew() {
      if (!session) return;
      try {
        const next = demoMode && !user ? null : await refreshOnce(session, demoMode ? data.accounts : undefined);
        if (cancelled || next === session) return;
        setSession(next);
        if (!next) setLoginMessage("Your session ended. Sign in again to continue.");
      } catch {
        if (!cancelled) setLoginMessage("We couldn't renew your session. Sign in again to continue.");
      }
    }
    renew();
    const timeout = window.setTimeout(renew, Math.max(0, session.accessExpiresAt - Date.now() - 25_000));
    window.addEventListener("focus", renew);
    document.addEventListener("visibilitychange", renew);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      window.removeEventListener("focus", renew);
      document.removeEventListener("visibilitychange", renew);
    };
  }, [data.accounts, ready, session, user]);

  useEffect(() => {
    if (!ready) return;
    if (page && !authenticated) router.replace("/login");
    if (path === "/login" && authenticated) router.replace("/dashboard");
  }, [authenticated, page, path, ready, router]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  // The live dashboard uses the monitoring event feed directly.

  const userId = user?.id ?? "";
  const addUpdate = (incident: Incident, text: string, at: string) => ({ ...incident, updates: [...incident.updates, { at, by: userId, text }] });

  const acknowledgeAlert = useCallback((alertId: string) => {
    const at = new Date().toISOString();
    setOps((current) => current && {
      ...current,
      alerts: current.alerts.map((alert) => alert.id === alertId && alert.status === "Open" ? { ...alert, status: "Acknowledged", acknowledgedBy: userId, acknowledgedAt: at } : alert),
    });
    setNotice(`Alert ${alertId} acknowledged.`);
  }, [userId]);

  const personName = useCallback((id?: string) => {
    if (!id) return "Unassigned";
    if (id === "system") return "System";
    return data.accounts.find((item) => item.id === id)?.name ?? "Former user";
  }, [data.accounts]);

  if (!page && path !== "/login") return null;
  if (!ready || !ops || !authenticated || !user || !session || !page) {
    return <Login light={light} setLight={setLight} enabled={ready && !authenticated} message={loginMessage} accounts={data.accounts}
      onSignIn={async (email, password, remember) => {
        const result = await signIn(data.accounts, email, password, remember);
        if (!result.session) return result.error;
        writeSession(result.session);
        setSession(result.session);
        setLoginMessage("");
        const target = page && roleCan(result.session.user.role, page.permission) ? page.path : "/dashboard";
        router.replace(target);
      }} />;
  }

  function save(next: AdminData, message: string) {
    try {
      localStorage.setItem(dataKey, JSON.stringify(next));
      setData(next);
      setNotice(message);
    } catch {
      setNotice("Browser storage is unavailable. Your changes could not be saved.");
    }
  }

  function createIncident(input: NewIncident): Incident {
    const at = new Date().toISOString();
    const current = ops!;
    const next = Math.max(0, ...current.incidents.map((item) => Number(item.id.slice(4)) || 0)) + 1;
    const incident: Incident = {
      id: `INC-${String(next).padStart(4, "0")}`, title: input.title, severity: input.severity, status: "Open",
      deviceId: input.deviceId, assignedTo: input.assignedTo || undefined, openedAt: at, alertIds: input.alertIds,
      updates: [{ at, by: userId, text: input.note?.trim() || "Incident created." }],
    };
    setOps({
      ...current, incidents: [incident, ...current.incidents],
      alerts: current.alerts.map((alert) => input.alertIds.includes(alert.id) ? { ...alert, incidentId: incident.id } : alert),
    });
    setNotice(`Incident ${incident.id} created.`);
    return incident;
  }

  function updateIncident(incidentId: string, change: IncidentChange, note?: string) {
    const at = new Date().toISOString();
    setOps((current) => current && {
      ...current,
      incidents: current.incidents.map((incident) => {
        if (incident.id !== incidentId) return incident;
        let next = incident;
        if (change.assignedTo !== undefined && change.assignedTo !== (incident.assignedTo ?? "")) {
          next = addUpdate({ ...next, assignedTo: change.assignedTo || undefined }, `Assigned to ${personName(change.assignedTo || undefined)}.`, at);
        }
        if (change.status && change.status !== incident.status) {
          next = addUpdate({ ...next, status: change.status, resolvedAt: change.status === "Resolved" ? at : undefined }, `Status changed to ${change.status}.`, at);
        }
        if (note?.trim()) next = addUpdate(next, note.trim(), at);
        return next;
      }),
    });
    setNotice(`Incident ${incidentId} updated.`);
  }

  function toggleSidebar() {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    try { localStorage.setItem("innovera-sidebar-collapsed", String(next)); } catch {}
  }

  async function logOut() {
    await signOut();
    setSession(null);
    setMobileOpen(false);
    setNotice("");
    setLoginMessage("");
    router.replace("/login");
  }

  const portal: Portal = {
    user, role: user.role, can: (permission) => roleCan(user.role, permission),
    data, ops, timezone: data.tenant.timezone, light, personName,
    device: (id) => ops.devices.find((item) => item.id === id),
    assignees: data.accounts.filter((item) => item.active && item.role !== "viewer"),
    saveAdmin: save, acknowledgeAlert, createIncident, updateIncident, notify: setNotice,
  };

  const allowed = portal.can(page.permission);
  const visible = nav.filter((item) => portal.can(item.permission));
  const sections = [...new Set(visible.map((item) => item.section))];
  const heading = page.path === "/dashboard" ? dashboardHeading[user.role] : page;
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

  return <PortalContext.Provider value={portal}>
    <div className={`workspace${sidebarCollapsed ? " noc-sidebar-collapsed" : ""}`}>
      {mobileOpen && <button className="sidebar-overlay" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <aside id="noc-main-sidebar" className={`sidebar ${mobileOpen ? "opened" : ""}`}>
        <div className="noc-tenant-header" title={"Tenant: " + data.tenant.name} aria-label={"Tenant: " + data.tenant.name}>
          <Building2 size={19} strokeWidth={1.6} aria-hidden="true" />
          <span className="noc-tenant-label">{data.tenant.name}</span>
        </div>
        {sections.map((section) => <div className="nav-group" key={section}>
          <div className="nav-section">{section}</div>
          <nav aria-label={section}>{visible.filter((item) => item.section === section).map(({ path: href, title, icon: Icon }) =>
            <Link key={href} href={href} className={path === href ? "nav-link active" : "nav-link"} aria-current={path === href ? "page" : undefined} aria-label={title} title={sidebarCollapsed ? title : undefined} onClick={() => setMobileOpen(false)}>
              <Icon size={16} strokeWidth={1.5} /><span>{title}</span>
            </Link>
          )}</nav>
        </div>)}
      </aside>
      <div className={`main-shell${page.path === "/alert-analysis" ? " alert-analysis-shell" : ""}`}>
        <header className="topbar">
          <div className="noc-topbar-start">
            <button type="button" className="icon-button mobile-toggle"
              aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
              aria-expanded={mobileOpen} aria-controls="noc-main-sidebar"
              onClick={() => setMobileOpen(!mobileOpen)}><Menu size={17} strokeWidth={1.5} /></button>
            <button type="button" className="icon-button noc-desktop-sidebar-toggle"
              aria-label={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
              title={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
              aria-expanded={!sidebarCollapsed} aria-controls="noc-main-sidebar" onClick={toggleSidebar}>
              {sidebarCollapsed ? <ChevronRight size={19} strokeWidth={1.6} /> : <ChevronLeft size={19} strokeWidth={1.6} />}
            </button>
            <Link href="/dashboard" className="noc-topbar-brand"><Brand /></Link>
          </div>
          <div className="toolbar">
            <ProfileMenu name={user.name} role={user.role} initials={initials} light={light} setLight={setLight} onSignOut={logOut} />
          </div>
        </header>
        <main className="main-content">
          <div className="breadcrumb noc-page-path" aria-label="Current page">
            <span>{page.section}</span><ChevronRight size={13} strokeWidth={1.5} /><strong>{page.title}</strong>
          </div>
          {allowed ? <>
            <div className="page-heading"><div><h1>{heading.title}</h1>{heading.description && <p>{heading.description}</p>}</div></div>
            {page.render()}
          </> : <NoAccess title={page.title} role={user.role} />}
        </main>
      </div>
      {notice && <div className="toast" role="status">{notice}</div>}
    </div>
  </PortalContext.Provider>;
}

function ProfileMenu({ name, role, initials, light, setLight, onSignOut }: {
  name: string; role: Role; initials: string; light: boolean;
  setLight: (light: boolean) => void; onSignOut: () => Promise<void>;
}) {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const open = hovered || pinned;

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) {
        setHovered(false);
        setPinned(false);
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setHovered(false);
        setPinned(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return <div ref={container} className="noc-profile"
    onPointerEnter={event => { if (event.pointerType === "mouse") setHovered(true); }}
    onPointerLeave={() => setHovered(false)}>
    <button ref={trigger} type="button" className="noc-profile-trigger" aria-label={"Account menu for " + name}
      aria-expanded={open} aria-controls="noc-account-options"
      onClick={() => { setPinned(!pinned); if (pinned) setHovered(false); }}>
      <span className="avatar noc-profile-avatar">{initials}</span>
      <span className="noc-profile-name"><strong>{name}</strong><small>{roles[role]}</small></span>
      <ChevronDown size={15} strokeWidth={1.5} />
    </button>
    {open && <div className="noc-profile-popup" id="noc-account-options">
      <div className="noc-profile-identity"><strong>{name}</strong><small>{roles[role]}</small></div>
      <ThemeButton light={light} setLight={setLight} textLabel />
      <button type="button" className="noc-profile-action noc-profile-signout" onClick={() => {
        setPinned(false); setHovered(false); void onSignOut();
      }}><LogOut size={16} strokeWidth={1.5} />Sign out</button>
    </div>}
  </div>;
}

function UnderDevelopment() {
  return <div className="noc-under-development" role="status">Under development</div>;
}

function NoAccess({ title, role }: { title: string; role: Role }) {
  return <div className="no-access">
    <Panel title="You don't have access to this page" description={`${title} is not available to the ${roles[role]} role.`}>
      <p className="muted">If you need it for your work, ask a System Administrator to change your role.</p>
      <Link className="panel-link" href="/dashboard">Go to your dashboard</Link>
    </Panel>
  </div>;
}

function ThemeButton({ light, setLight, textLabel = false }: { light: boolean; setLight: (light: boolean) => void; textLabel?: boolean }) {
  function toggle() {
    const theme = !light ? "light" : "dark";
    setLight(!light);
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("innovera-theme", theme); } catch {}
  }
  return <button type="button" className={textLabel ? "noc-profile-action" : "icon-button"} aria-label={light ? "Switch to dark mode" : "Switch to light mode"} onClick={toggle}>{light ? <Moon size={16} strokeWidth={1.5} /> : <Sun size={16} strokeWidth={1.5} />}{textLabel && (light ? "Dark mode" : "Light mode")}</button>;
}

function Login({ light, setLight, enabled, message, accounts, onSignIn }: {
  light: boolean; setLight: (light: boolean) => void; enabled: boolean; message: string; accounts: Account[];
  onSignIn: (email: string, password: string, remember: boolean) => Promise<string | undefined>;
}) {
  const active = useMemo(() => accounts.filter((item) => item.active), [accounts]);
  const [email, setEmail] = useState(
  () => active.find(item => item.role === "admin")?.email
    ?? active[0]?.email
    ?? ""
);
  const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError((await onSignIn(email, String(form.get("password")), form.get("remember") === "on")) ?? "");
    setBusy(false);
  }

  return <main className="login">
    <div className="login-theme"><ThemeButton light={light} setLight={setLight} /></div>
    <section className="login-form">
      <div className="login-logo"><Brand /></div>
      <h2>Sign in</h2>
      <form onSubmit={submit}>
        <label>Email<input name="email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" /></label>
        <label>Password<input name="password" type="password" required defaultValue={demoMode ? demoPassword : ""} autoComplete="current-password" /></label>
        <label className="checkbox"><input name="remember" type="checkbox" defaultChecked /> Keep me signed in on this device</label>
        {error ? <p className="error" role="alert">{error}</p> : message && <p className="muted" role="status">{message}</p>}
        <Button variant="primary" type="submit" disabled={!enabled || busy}>{busy ? "Signing in…" : "Sign in"}</Button>
      </form>
      {demoMode && active.length > 0 && <div className="demo-accounts">
        <p>Demo accounts</p>
        <div>{active.map((item) => <button key={item.id} type="button" className={item.email === email ? "chip selected" : "chip"} aria-pressed={item.email === email} onClick={() => setEmail(item.email)}>
          <strong>{roles[item.role]}</strong><small>{item.email}</small>
        </button>)}</div>
      </div>}
    </section>
  </main>;
}

