import type {
  AiAnalysisResult, AskAlertRequest, AskAlertResponse, ChatHistoryMessage, DemoAlert,
} from "../types";

const AI_URL = "http://127.0.0.1:8081/api/ai";

export async function checkAiHealth() {
  try {
    const r = await fetch(`${AI_URL}/health`);
    return (await r.json()).ollama === true;
  } catch {
    return false;
  }
}

function toAlertPayload(alert: DemoAlert): AskAlertRequest["alert"] {
  return {
    alertId: alert.id, type: alert.type, title: alert.title,
    deviceName: alert.device, ip: alert.ip, check: alert.check,
    severity: alert.severity, observed: alert.observed,
    threshold: alert.threshold, source: alert.source,
    triggeredAt: alert.triggeredAt,
  };
}

export async function analyzeAlert(alert: DemoAlert): Promise<AiAnalysisResult> {
  const r = await fetch(`${AI_URL}/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(toAlertPayload(alert)),
  });
  if (!r.ok) throw new Error("AI service error " + r.status);
  return (await r.json()) as AiAnalysisResult;
}

export async function askAlert(
  alert: DemoAlert,
  analysis: AiAnalysisResult["analysis"] | null,
  history: ChatHistoryMessage[],
  question: string,
): Promise<AskAlertResponse> {
  const body: AskAlertRequest = {
    alert: toAlertPayload(alert),
    analysis,
    history,
    question,
  };
  const r = await fetch(`${AI_URL}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error("AI service error " + r.status);
  return (await r.json()) as AskAlertResponse;
}
