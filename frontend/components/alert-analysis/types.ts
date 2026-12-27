export type AlertSeverity = "Critical" | "Major" | "Minor";
export type AlertStatus = "Open" | "Acknowledged" | "Resolved";
export type AlertSource = "Nagios" | "Prometheus" | "Grafana";
export type AlertType = "host" | "interface" | "disk" | "service" | "unknown";

export type DemoAlert = {
  id: string;
  type: AlertType;
  severity: AlertSeverity;
  status: AlertStatus;
  source: AlertSource;
  title: string;
  device: string;
  ip: string;
  check: string;
  observed: string;
  threshold: string;
  triggeredAt: string;
  site: string;
};

export type AiAnalysisResult = {
  aiAvailable: boolean;
  fallbackText?: string;
  analysis?: {
    summary: string;
    likely_causes: { cause: string; evidence: string; hypothesis: boolean }[];
    recommended_actions: { action: string; command: string | null }[];
    confidence: string | number;
    missing_data: string[];
  };
};

export type ChatHistoryMessage = { role: "user" | "assistant"; content: string };

export type AskAlertRequest = {
  alert: {
    alertId: string;
    type: AlertType;
    title: string;
    deviceName: string;
    ip: string;
    check: string;
    severity: AlertSeverity;
    observed: string;
    threshold: string;
    source: string;
    triggeredAt: string;
  };
  analysis: AiAnalysisResult["analysis"] | null;
  history: ChatHistoryMessage[];
  question: string;
};

export type AskAlertResponse =
  | { aiAvailable: true; answer: string; seconds: number }
  | { aiAvailable: false; reason: string; seconds: number };
