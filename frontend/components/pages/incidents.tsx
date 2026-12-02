"use client";

import { Plus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { dateTimeFormat, timeAgo } from "../../lib/format";
import { incidentStatuses, severities, type Incident, type IncidentStatus, type Severity } from "../../lib/ops";
import { usePortal, type NewIncident } from "../portal";
import { AlertStatusLabel, Button, DetailRow, Empty, IncidentStatusLabel, Modal, Panel, SearchFilter, Select, SeverityLabel } from "../ui";

const active = "Open or investigating";

export function Incidents() {
  const { ops, device, can, personName } = usePortal();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(active);
  const [severity, setSeverity] = useState("All severities");
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const query = search.trim().toLowerCase();

  // Links such as /incidents#INC-0012 open that incident.
  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (id && ops.incidents.some((item) => item.id === id)) {
        setSelected(id);
        setStatus("All statuses");
      }
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [ops.incidents]);

  function close() {
    setSelected(null);
    if (window.location.hash) history.replaceState(null, "", window.location.pathname);
  }

  const incidents = ops.incidents.filter((incident) =>
    (status === "All statuses" || (status === active ? incident.status !== "Resolved" : incident.status === status)) &&
    (severity === "All severities" || incident.severity === severity) &&
    `${incident.id} ${incident.title} ${device(incident.deviceId)?.hostname ?? ""}`.toLowerCase().includes(query));
  const current = ops.incidents.find((item) => item.id === selected);
  const open = ops.incidents.filter((item) => item.status !== "Resolved").length;

  return <Panel title="Incidents" description={`${open} active of ${ops.incidents.length}`}
    action={can("incidents.manage") && <Button variant="primary" onClick={() => setCreating(true)}><Plus size={16} strokeWidth={1.5} /> New incident</Button>}>
    <div className="filters">
      <SearchFilter label="Search incidents" placeholder="Incident or device" value={search} onChange={setSearch} />
      <Select label="Filter by status" value={status} options={[active, "All statuses", ...incidentStatuses]} onChange={setStatus} />
      <Select label="Filter by severity" value={severity} options={["All severities", ...severities]} onChange={setSeverity} />
    </div>
    <div className="table-wrap"><table>
      <thead><tr><th>Incident</th><th>Severity</th><th>Status</th><th>Assigned to</th><th>Opened</th><th><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{incidents.map((incident) => <tr key={incident.id}>
        <td><strong>{incident.title}</strong><small className="record-id">{incident.id} · {device(incident.deviceId)?.hostname} · {incident.alertIds.length} alert{incident.alertIds.length === 1 ? "" : "s"}</small></td>
        <td><SeverityLabel severity={incident.severity} /></td>
        <td><IncidentStatusLabel status={incident.status} /></td>
        <td>{personName(incident.assignedTo)}</td>
        <td><time dateTime={incident.openedAt}>{timeAgo(incident.openedAt)}</time></td>
        <td><button className="table-link" aria-label={`Open ${incident.id}`} onClick={() => setSelected(incident.id)}>Open</button></td>
      </tr>)}</tbody>
    </table></div>
    {!incidents.length && <Empty>No incidents match these filters.</Empty>}
    {current && <IncidentPanel incident={current} close={close} />}
    {creating && <Modal title="New incident" close={() => setCreating(false)}><IncidentForm onCancel={() => setCreating(false)} onDone={(incident) => { setCreating(false); setSelected(incident.id); }} /></Modal>}
  </Panel>;
}

/** The incident panel: details, related alerts, assignment, status and the update timeline (FR-18). */
export function IncidentPanel({ incident, close }: { incident: Incident; close: () => void }) {
  const { ops, device, can, personName, assignees, updateIncident, timezone } = usePortal();
  const [status, setStatus] = useState<IncidentStatus>(incident.status);
  const [assignedTo, setAssignedTo] = useState(incident.assignedTo ?? "");
  const [note, setNote] = useState("");
  const format = dateTimeFormat(timezone);
  const host = device(incident.deviceId);
  const alerts = ops.alerts.filter((alert) => incident.alertIds.includes(alert.id));
  const manage = can("incidents.manage");
  const changed = status !== incident.status || assignedTo !== (incident.assignedTo ?? "") || note.trim();

  useEffect(() => {
    setStatus(incident.status);
    setAssignedTo(incident.assignedTo ?? "");
  }, [incident.status, incident.assignedTo]);

  function submit(event: FormEvent) {
    event.preventDefault();
    updateIncident(incident.id, { status, assignedTo }, note);
    setNote("");
  }

  return <Modal title={`${incident.id} · ${incident.title}`} close={close} wide>
    <div className="incident-layout">
      <div>
        <dl className="details">
          <DetailRow label="Severity"><SeverityLabel severity={incident.severity} /></DetailRow>
          <DetailRow label="Status"><IncidentStatusLabel status={incident.status} /></DetailRow>
          <DetailRow label="Device">{host ? `${host.hostname} · ${host.ip} · ${host.site}` : incident.deviceId}</DetailRow>
          <DetailRow label="Assigned to">{personName(incident.assignedTo)}</DetailRow>
          <DetailRow label="Opened">{format.format(new Date(incident.openedAt))}</DetailRow>
          {incident.resolvedAt && <DetailRow label="Resolved">{format.format(new Date(incident.resolvedAt))}</DetailRow>}
        </dl>
        <h3 className="section-title">Related alerts</h3>
        {alerts.length ? <ul className="plain-list">{alerts.map((alert) => <li key={alert.id}>
          <SeverityLabel severity={alert.severity} /> <span>{alert.message}</span>
          <small className="record-id">{alert.id} · <AlertStatusLabel status={alert.status} /></small>
        </li>)}</ul> : <p className="muted">No alerts linked.</p>}
        {manage && <form className="edit-form incident-update" onSubmit={submit}>
          <h3 className="section-title">Update incident</h3>
          <div className="form-row">
            <label>Status<select value={status} onChange={(event) => setStatus(event.target.value as IncidentStatus)}>{incidentStatuses.map((item) => <option key={item}>{item}</option>)}</select></label>
            <label>Assigned to<select value={assignedTo} onChange={(event) => setAssignedTo(event.target.value)}>
              <option value="">Unassigned</option>
              {assignees.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select></label>
          </div>
          <label>Note<textarea rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="What did you find or do?" /></label>
          <div className="form-actions"><Button variant="primary" type="submit" disabled={!changed}>Save update</Button></div>
        </form>}
      </div>
      <div>
        <h3 className="section-title">Timeline</h3>
        <ol className="timeline">{[...incident.updates].reverse().map((update, index) => <li key={`${update.at}-${index}`}>
          <p>{update.text}</p>
          <small>{personName(update.by)} · <time dateTime={update.at}>{format.format(new Date(update.at))}</time></small>
        </li>)}</ol>
      </div>
    </div>
  </Modal>;
}

export function IncidentForm({ initial, onCancel, onDone }: { initial?: Partial<NewIncident>; onCancel: () => void; onDone: (incident: Incident) => void }) {
  const { ops, assignees, createIncident, user } = usePortal();
  const [deviceId, setDeviceId] = useState(initial?.deviceId ?? ops.devices[0]?.id ?? "");
  const [alertIds, setAlertIds] = useState<string[]>(initial?.alertIds ?? []);
  const [error, setError] = useState("");
  const candidates = ops.alerts.filter((alert) => alert.deviceId === deviceId && alert.status !== "Resolved" && (!alert.incidentId || alertIds.includes(alert.id)));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title")).trim();
    if (!title) return setError("Enter a short title for the incident.");
    onDone(createIncident({
      title, severity: form.get("severity") as Severity, deviceId, alertIds,
      assignedTo: String(form.get("assignedTo")), note: String(form.get("note")),
    }));
  }

  return <form className="edit-form" onSubmit={submit}>
    <label>Title<input name="title" required maxLength={120} defaultValue={initial?.title} /></label>
    <div className="form-row">
      <label>Severity<select name="severity" defaultValue={initial?.severity ?? "Major"}>{severities.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label>Device<select value={deviceId} onChange={(event) => { setDeviceId(event.target.value); setAlertIds([]); }} disabled={Boolean(initial?.deviceId)}>
        {ops.devices.map((item) => <option key={item.id} value={item.id}>{item.hostname}</option>)}
      </select></label>
    </div>
    <label>Assigned to<select name="assignedTo" defaultValue={initial?.assignedTo ?? (assignees.some((item) => item.id === user.id) ? user.id : "")}>
      <option value="">Unassigned</option>
      {assignees.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    {candidates.length > 0 && <fieldset className="checks"><legend>Related alerts</legend>
      {candidates.map((alert) => <label key={alert.id} className="checkbox">
        <input type="checkbox" checked={alertIds.includes(alert.id)} onChange={(event) => setAlertIds(event.target.checked ? [...alertIds, alert.id] : alertIds.filter((id) => id !== alert.id))} />
        {alert.id} · {alert.message}
      </label>)}
    </fieldset>}
    <label>First note<textarea name="note" rows={3} maxLength={1000} placeholder="What is known so far?" /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="dialog-actions"><Button onClick={onCancel}>Cancel</Button><Button type="submit" variant="primary">Create incident</Button></div>
  </form>;
}
