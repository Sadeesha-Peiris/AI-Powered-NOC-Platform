// Real-time updates (SRS 6.2): new alerts, device status changes and AI results without refreshing.
// With NEXT_PUBLIC_SOCKET_URL set, connects to the backend Socket.IO server and authenticates with
// the access token. Without it, a demo feed emits a few sample events so the UI can be shown.
import { io } from "socket.io-client";
import type { Alert, HostState } from "./ops";

export const socketUrl = (process.env.NEXT_PUBLIC_SOCKET_URL ?? "").replace(/\/$/, "");

export type ConnectionState = "connecting" | "live" | "demo" | "offline";
export type DeviceStatusChanged = { deviceId: string; status: HostState; changedAt: string };
export type AnalysisReady = { alertId?: string; incidentId?: string; analysisId: string };

export type RealtimeHandlers = {
  onConnection: (state: ConnectionState) => void;
  onAlert: (alert: Alert) => void;
  onDeviceStatus: (event: DeviceStatusChanged) => void;
  onAnalysis?: (event: AnalysisReady) => void;
};

/** Connects and returns a disconnect function. `getToken` is called on every (re)connect. */
export function connectRealtime(getToken: () => string | undefined, handlers: RealtimeHandlers): () => void {
  if (socketUrl) {
    handlers.onConnection("connecting");
    const socket = io(socketUrl, { auth: (send) => send({ token: getToken() }), transports: ["websocket"] });
    socket.on("connect", () => handlers.onConnection("live"));
    socket.on("disconnect", () => handlers.onConnection("offline"));
    socket.on("connect_error", () => handlers.onConnection("offline"));
    socket.on("alert.new", handlers.onAlert);
    socket.on("device.status_changed", handlers.onDeviceStatus);
    if (handlers.onAnalysis) socket.on("analysis.ready", handlers.onAnalysis);
    return () => { socket.disconnect(); };
  }

  handlers.onConnection("demo");
  const timers = demoEvents.map(({ after, emit }) => window.setTimeout(() => emit(handlers), after));
  return () => timers.forEach((timer) => window.clearTimeout(timer));
}

// Demo feed: fixed ids, so receivers that ignore duplicates (FR-19) show each event once.
const demoEvents: { after: number; emit: (handlers: RealtimeHandlers) => void }[] = [
  {
    after: 45_000,
    emit: ({ onAlert }) => onAlert({
      id: "ALT-0046", deviceId: "dev-dist-switch-01", service: "Interfaces", severity: "Major", status: "Open", source: "Prometheus",
      message: "Uplink Gi1/0/1 utilisation above 85%", observed: "87%", threshold: "> 85% for 10 min", triggeredAt: new Date().toISOString(),
    }),
  },
];
