import { io } from "socket.io-client";

export type MonitoringConnection =
  "connecting" | "live" | "offline";

export function connectMonitoringRealtime(
  onUpdate: () => void,
  onConnection: (state: MonitoringConnection) => void
): () => void {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.NEXT_PUBLIC_LOCAL_MONITORING_ENABLED !== "true"
  ) {
    onConnection("offline");
    return () => {};
  }

  onConnection("connecting");

  const socket = io("http://127.0.0.1:3003", {
    transports: ["websocket"],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });

  socket.on("connect", () => {
    onConnection("live");
    onUpdate();
  });

  socket.on("disconnect", () => {
    onConnection("offline");
  });

  socket.on("connect_error", () => {
    onConnection("offline");
  });

  socket.on("device.status_changed", onUpdate);
  socket.on("service.status_changed", onUpdate);
  socket.on("collector.status_changed", onUpdate);
  socket.on("alert.new", onUpdate);

  return () => {
    socket.removeAllListeners();
    socket.disconnect();
  };
}