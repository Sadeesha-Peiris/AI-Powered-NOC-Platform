"use client";

// Administration pages: users and roles, tenant settings, notification settings and log.
import Link from "next/link";
import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { demoDeliveries, roles, tenantTimezones, type Account, type Delivery, type NotificationPolicy, type Role, type Tenant } from "../../lib/demo";
import { permissionLabels, rolePermissions, type Permission } from "../../lib/permissions";
import { usePortal } from "../portal";
import { AlertStatusLabel, Button, Modal, Panel, SearchFilter, Select, SeverityLabel, Status } from "../ui";

export function Accounts() {
  const { data, saveAdmin } = usePortal();
  const accounts = data.accounts;
  const onSave = (next: Account[]) => saveAdmin({ ...data, accounts: next }, "Account saved.");
  const [edit, setEdit] = useState<Account | "new" | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filterRole, setFilterRole] = useState("All roles");
  const current = edit && edit !== "new" ? edit : null;
  const query = search.trim().toLowerCase();
  const filtered = accounts.filter((item) => (filterRole === "All roles" || roles[item.role] === filterRole) && `${item.name} ${item.email}`.toLowerCase().includes(query));

  function openEditor(account: Account | "new") {
    setError("");
    setEdit(account);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name")).trim();
    const email = String(form.get("email")).trim().toLowerCase();
    if (!name) return setError("Enter a name for this account.");
    if (accounts.some((item) => item.email === email && item.id !== current?.id)) return setError("An account with this email already exists.");
    const next = { id: current?.id ?? crypto.randomUUID(), name, email, role: form.get("role") as Role, active: form.get("active") === "on" };
    const updated = current ? accounts.map((item) => item.id === current.id ? next : item) : [...accounts, next];
    if (!updated.some((item) => item.role === "admin" && item.active)) return setError("Keep at least one active administrator for this tenant.");
    onSave(updated);
    setEdit(null);
  }

  return <div className="page-stack"><Panel title="Tenant accounts" description={`${accounts.filter((item) => item.active).length} active of ${accounts.length} accounts`} action={<Button variant="primary" onClick={() => openEditor("new")}><Plus size={16} strokeWidth={1.5} /> Add user</Button>}>
    <div className="filters"><SearchFilter label="Search users" placeholder="Name or email" value={search} onChange={setSearch} /><Select label="Filter by role" value={filterRole} options={["All roles", ...Object.values(roles)]} onChange={setFilterRole} /></div>
    <div className="table-wrap"><table><thead><tr><th>Account</th><th>Role</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{filtered.map((item) => <tr key={item.id}><td><strong>{item.name}</strong><small>{item.email}</small></td><td>{roles[item.role]}</td><td><Status tone={item.active ? "positive" : "neutral"}>{item.active ? "Active" : "Disabled"}</Status></td><td><button className="table-link" aria-label={`Edit ${item.name}`} onClick={() => openEditor(item)}>Edit</button></td></tr>)}</tbody></table></div>
    {!filtered.length && <p className="empty">No accounts match these filters.</p>}
    {edit && <Modal title={current ? `Edit ${current.name}` : "Add user"} close={() => setEdit(null)}><form className="edit-form" onSubmit={save}>
      <label>Full name<input name="name" required maxLength={80} defaultValue={current?.name} /></label>
      <label>Email address<input name="email" type="email" required maxLength={254} defaultValue={current?.email} /></label>
      <label>Role<select name="role" aria-label="Role" defaultValue={current?.role ?? "engineer"}>{(Object.keys(roles) as Role[]).map((role) => <option key={role} value={role}>{roles[role]}</option>)}</select></label>
      <label className="checkbox"><input type="checkbox" name="active" defaultChecked={current?.active ?? true} /> Account active</label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions"><Button onClick={() => setEdit(null)}>Cancel</Button><Button type="submit" variant="primary">Save account</Button></div>
    </form></Modal>}
  </Panel>
  <RolePermissions />
  </div>;
}

/** Read-only view of the permission matrix that the route guards (and the backend) enforce. */
function RolePermissions() {
  const roleKeys = Object.keys(roles) as Role[];
  return <Panel title="Roles and permissions" description="What each role can do. The backend enforces the same rules on every request.">
    <div className="table-wrap matrix"><table>
      <thead><tr><th>Permission</th>{roleKeys.map((role) => <th key={role}>{roles[role]}</th>)}</tr></thead>
      <tbody>{(Object.keys(permissionLabels) as Permission[]).map((permission) => <tr key={permission}>
        <td>{permissionLabels[permission]}</td>
        {roleKeys.map((role) => <td key={role}>{rolePermissions[role].includes(permission)
          ? <Status tone="positive">Allowed</Status> : <Status tone="neutral">No access</Status>}</td>)}
      </tr>)}</tbody>
    </table></div>
  </Panel>;
}

export function TenantSettings() {
  const { data, saveAdmin } = usePortal();
  const tenant = data.tenant;
  const onSave = (next: Tenant) => saveAdmin({ ...data, tenant: next }, "Tenant settings saved.");
  const [error, setError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name")).trim();
    const email = String(form.get("email")).trim();
    if (!name) return setError("Enter an organization name.");
    setError("");
    onSave({ ...tenant, name, email, timezone: form.get("timezone") as Tenant["timezone"] });
  }
  return <div className="settings-grid">
    <Panel title="Organization profile">
      <form key={JSON.stringify(tenant)} className="edit-form" onSubmit={submit} onReset={() => setError("")}>
        <label>Organization name<input name="name" required maxLength={80} defaultValue={tenant.name} /></label>
        <label>Administrative contact email<input name="email" type="email" required maxLength={254} defaultValue={tenant.email} /></label>
        <label>Time zone<select name="timezone" aria-label="Time zone" defaultValue={tenant.timezone}>{tenantTimezones.map((zone) => <option key={zone}>{zone}</option>)}</select></label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions"><Button type="submit" variant="primary">Save tenant settings</Button><button className="button secondary" type="reset">Reset</button></div>
      </form>
    </Panel>
    <Panel title="Tenant details">
      <dl className="details"><div className="detail-row"><dt>Tenant ID</dt><dd>{tenant.slug}</dd></div><div className="detail-row"><dt>Log time zone</dt><dd>{tenant.timezone}</dd></div></dl>
      <p className="muted">Applies to timestamps in the notification log</p>
    </Panel>
  </div>;
}

export function NotificationSettings() {
  const { data, saveAdmin } = usePortal();
  const policy = data.policy;
  const onSave = (next: NotificationPolicy) => saveAdmin({ ...data, policy: next }, "Notification settings saved.");
  const [error, setError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const sender = String(form.get("sender")).trim();
    if (!sender) return setError("Enter a sender display name.");
    setError("");
    onSave({ enabled: form.get("enabled") === "on", sender, replyTo: String(form.get("replyTo")).trim() });
  }
  return <div className="settings-grid">
    <Panel title="Email delivery">
      <form key={JSON.stringify(policy)} className="edit-form" onSubmit={submit} onReset={() => setError("")}>
        <label className="checkbox delivery-toggle"><input name="enabled" type="checkbox" defaultChecked={policy.enabled} /> Enable critical-alert emails</label>
        <label>Sender display name<input name="sender" required maxLength={80} defaultValue={policy.sender} /></label>
        <label>Reply-to email<input name="replyTo" type="email" maxLength={254} defaultValue={policy.replyTo} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions"><Button type="submit" variant="primary">Save notification settings</Button><button className="button secondary" type="reset">Reset</button></div>
      </form>
    </Panel>
    <Panel title="Delivery rules" action={<Status tone={policy.enabled ? "positive" : "paused"}>{policy.enabled ? "Enabled" : "Paused"}</Status>}>
      <dl className="details"><div className="detail-row"><dt>Severity</dt><dd><Status tone="negative">Critical</Status></dd></div><div className="detail-row"><dt>Recipients</dt><dd>Tenant administrators and the device’s responsible user</dd></div></dl>
      <p className="muted">Email delivery is simulated</p>
      <Link className="panel-link" href="/notification-log">View notification log</Link>
    </Panel>
  </div>;
}

export function NotificationLog() {
  const { timezone, ops, device } = usePortal();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All statuses");
  const [selected, setSelected] = useState<Delivery | null>(null);
  const query = search.trim().toLowerCase();
  const deliveries = demoDeliveries.filter((item) => (status === "All statuses" || item.status === status) &&
    `${item.id} ${item.alert} ${item.subject} ${item.recipient}`.toLowerCase().includes(query));
  const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: timezone });
  return <Panel title="Email delivery history" description={`Sample deliveries · ${timezone}`}>
    <div className="filters"><SearchFilter label="Search notifications" placeholder="Recipient, alert, or subject" value={search} onChange={setSearch} /><Select label="Filter by delivery status" value={status} options={["All statuses", "Sent", "Failed"]} onChange={setStatus} /></div>
    <div className="table-wrap delivery-table"><table><thead><tr><th>Notification</th><th>Recipient</th><th>Attempted at</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{deliveries.map((item) => <tr key={item.id}><td><strong>{item.subject}</strong><small className="record-id">{item.id} · {item.alert}</small></td><td>{item.recipient}<small>{item.recipientType}</small></td><td><time dateTime={item.timestamp}>{dateFormat.format(new Date(item.timestamp))}</time></td><td><Status tone={item.status === "Sent" ? "positive" : "negative"}>{item.status}</Status></td><td><button className="table-link" aria-label={`View details for ${item.id}`} onClick={() => setSelected(item)}>Details</button></td></tr>)}</tbody></table></div>
    {!deliveries.length && <p className="empty">No deliveries match these filters.</p>}
    {selected && <Modal title={`Delivery ${selected.id}`} close={() => setSelected(null)}>
      <p><strong>{selected.subject}</strong></p>
      <dl className="details">
        <div className="detail-row"><dt>Alert</dt><dd>{selected.alert}</dd></div>
        <div className="detail-row"><dt>Recipient</dt><dd>{selected.recipient} · {selected.recipientType}</dd></div>
        <div className="detail-row"><dt>Attempted at</dt><dd>{dateFormat.format(new Date(selected.timestamp))}</dd></div>
        <div className="detail-row"><dt>Status</dt><dd><Status tone={selected.status === "Sent" ? "positive" : "negative"}>{selected.status}</Status></dd></div>
        {selected.error && <div className="detail-row"><dt>Failure reason</dt><dd>{selected.error}</dd></div>}
      </dl>
      {(() => {
        const alert = ops.alerts.find((item) => item.id === selected.alert);
        const host = alert && device(alert.deviceId);
        if (!alert) return null;
        return <section className="alert-details" aria-labelledby="alert-details-title">
          <h3 id="alert-details-title">Alert details</h3>
          <p className="muted">{alert.message}</p>
          <dl className="details">
            <div className="detail-row"><dt>Severity</dt><dd><SeverityLabel severity={alert.severity} /></dd></div>
            <div className="detail-row"><dt>Alert state</dt><dd><AlertStatusLabel status={alert.status} /></dd></div>
            <div className="detail-row"><dt>Device</dt><dd>{host ? `${host.hostname} · ${host.ip}` : alert.deviceId}</dd></div>
            {host && <div className="detail-row"><dt>Location</dt><dd>{host.site}</dd></div>}
            {alert.service && <div className="detail-row"><dt>Check</dt><dd>{alert.service}</dd></div>}
            {alert.observed && <div className="detail-row"><dt>Observed</dt><dd>{alert.observed}</dd></div>}
            {alert.threshold && <div className="detail-row"><dt>Threshold</dt><dd>{alert.threshold}</dd></div>}
            <div className="detail-row"><dt>Triggered at</dt><dd>{dateFormat.format(new Date(alert.triggeredAt))}</dd></div>
          </dl>
        </section>;
      })()}
      <div className="dialog-actions"><Button onClick={() => setSelected(null)}>Close</Button></div>
    </Modal>}
  </Panel>;
}
