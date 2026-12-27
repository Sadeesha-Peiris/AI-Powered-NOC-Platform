"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUp, Bot, Check, CircleAlert, RotateCcw, Sparkles } from "lucide-react";
import { analyzeAlert, askAlert, checkAiHealth } from "./api/ai";
import type { AiAnalysisResult, ChatHistoryMessage, DemoAlert } from "./types";
import styles from "./AlertChat.module.css";

type Message = { id: number; role: "user" | "assistant"; text: string; pending?: boolean };
type AnalysisState = { status: "idle" | "loading" | "error" | "done"; data: AiAnalysisResult | null };
type AnalysisView = "indicate" | "check";
type FailedChat = { question: string; history: ChatHistoryMessage[] };

export function AlertChat({ alert, alerts, onAlertChange }: {
  alert: DemoAlert;
  alerts: DemoAlert[];
  onAlertChange: (id: string) => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [failedChat, setFailedChat] = useState<FailedChat | null>(null);
  const [connected, setConnected] = useState(false);
  const [state, setState] = useState<AnalysisState>({ status: "idle", data: null });
  const [view, setView] = useState<AnalysisView | null>(null);
  const sequence = useRef(0);
  const conversation = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const cache = useRef<Record<string, AiAnalysisResult>>({});
  const pending = useRef<Record<string, Promise<AiAnalysisResult> | undefined>>({});
  const activeAlertId = useRef(alert.id);
  const analysisRun = useRef(0);
  const chatRun = useRef(0);
  activeAlertId.current = alert.id;

  useEffect(() => {
    let active = true;
    const refreshHealth = () => checkAiHealth().then((healthy) => {
      if (active) setConnected(healthy);
    });
    void refreshHealth();
    const interval = window.setInterval(() => { void refreshHealth(); }, 30_000);
    window.addEventListener("focus", refreshHealth);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshHealth);
    };
  }, []);

  useEffect(() => {
    analysisRun.current += 1;
    chatRun.current += 1;
    setMessages([]);
    setDraft("");
    setNotice("");
    setFailedChat(null);
    setBusy(false);
    setState({ status: "idle", data: null });
    setView(null);
  }, [alert.id]);

  useEffect(() => {
    if (messages.length === 0 && state.status === "idle") return;
    const element = conversation.current;
    element?.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
  }, [messages, state.status]);

  useEffect(() => {
    const element = textarea.current;
    if (!element) return;

    const resize = () => {
      element.style.height = "auto";
      const computed = window.getComputedStyle(element);
      const maxHeight = Number.parseFloat(computed.lineHeight) * 4
        + Number.parseFloat(computed.paddingTop)
        + Number.parseFloat(computed.paddingBottom);
      element.style.height = `${Math.min(element.scrollHeight, maxHeight)}px`;
      element.style.overflowY = element.scrollHeight > maxHeight ? "auto" : "hidden";
    };

    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [draft]);

  async function ensureAnalysis() {
    const alertId = alert.id;
    const run = ++analysisRun.current;
    const cached = cache.current[alertId];
    if (cached) {
      setState({ status: "done", data: cached });
      return;
    }

    setState({ status: "loading", data: null });
    let request = pending.current[alertId];
    if (!request) {
      request = analyzeAlert(alert);
      pending.current[alertId] = request;
    }

    try {
      const data = await request;
      cache.current[alertId] = data;
      if (activeAlertId.current === alertId && analysisRun.current === run) {
        setState({ status: "done", data });
      }
    } catch {
      if (activeAlertId.current === alertId && analysisRun.current === run) {
        setState({ status: "error", data: null });
      }
    } finally {
      if (pending.current[alertId] === request) delete pending.current[alertId];
    }
  }

  async function copyAlertContext() {
    const text = [
      `${alert.id} · ${alert.severity} · ${alert.status}`,
      alert.title,
      `Device: ${alert.device} (${alert.ip})`,
      `Location: ${alert.site}`,
      alert.check ? `Check: ${alert.check}` : "",
      alert.observed ? `Observed: ${alert.observed}` : "",
      alert.threshold ? `Threshold: ${alert.threshold}` : "",
      `Source: ${alert.source}`,
    ].filter(Boolean).join("\n");

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setNotice("Clipboard access is unavailable in this browser.");
    }
  }

  async function send(text = draft, retry?: FailedChat) {
    const question = text.trim();
    if (!question || busy) return;

    const history = retry?.history ?? messages
      .filter((message) => !message.pending)
      .map(({ role, text: content }) => ({ role, content }));
    const alertId = alert.id;
    const run = ++chatRun.current;
    const assistantId = sequence.current++;
    if (!retry) {
      setMessages((current) => [...current, { id: sequence.current++, role: "user", text: question }]);
    }
    setMessages((current) => [...current, { id: assistantId, role: "assistant", text: "", pending: true }]);
    setDraft("");
    setBusy(true);
    setFailedChat(null);

    try {
      const response = await askAlert(alert, cache.current[alertId]?.analysis ?? null, history, question);
      if (activeAlertId.current !== alertId || chatRun.current !== run) return;
      if (!response.aiAvailable) console.warn("AI chat unavailable:", response.reason);
      const answer = response.aiAvailable
        ? response.answer
        : "I couldn't produce a reliable answer to that. Try rephrasing, or use the suggested questions.";
      setMessages((current) => current.map((message) => message.id === assistantId
        ? { ...message, text: answer, pending: false }
        : message));
    } catch {
      if (activeAlertId.current === alertId && chatRun.current === run) {
        setMessages((current) => current.filter((message) => message.id !== assistantId));
        setFailedChat({ question, history });
      }
    } finally {
      if (activeAlertId.current === alertId && chatRun.current === run) setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  function startNewChat() {
    analysisRun.current += 1;
    chatRun.current += 1;
    setMessages([]);
    setDraft("");
    setNotice("");
    setFailedChat(null);
    setBusy(false);
    setState({ status: "idle", data: null });
    setView(null);
    textarea.current?.focus();
  }

  const severityClass = alert.severity.toLowerCase();
  const triggeredAt = new Date(alert.triggeredAt).toLocaleString();

  return (
    <div className={styles.chat}>
      <div ref={conversation} className={styles.conversation} aria-live="polite">
        <div className={styles.chatHeader}>
          <div>
            <div className={styles.eyebrow}><Sparkles size={14} aria-hidden="true" /> AI ALERT ANALYSIS</div>
            <h1>Investigate this alert</h1>
            <p>Ask questions about the signal, its source, and what to check next.</p>
          </div>
          <div className={styles.chatControls}>
            <label className={styles.alertPicker}>
              <span>Alert</span>
              <select value={alert.id} onChange={(event) => onAlertChange(event.target.value)} aria-label="Select alert to analyze">
                {alerts.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.device}</option>)}
              </select>
            </label>
            <button className={styles.newChat} type="button" onClick={startNewChat} aria-label="Start a new chat">
              <RotateCcw size={15} aria-hidden="true" /><span>New chat</span>
            </button>
          </div>
        </div>

        <section className={styles.alertCard} aria-label={`Context for alert ${alert.id}`}>
          <div className={styles.alertMain}>
            <div className={styles.alertTitleRow}>
              <span className={`${styles.severity} ${styles[severityClass]}`}><CircleAlert size={14} aria-hidden="true" />{alert.severity}</span>
              <span className={styles.alertId}>{alert.id}</span>
              <span className={styles.status}>{alert.status}</span>
            </div>
            <h2>{alert.title}</h2>
            <p>{alert.device} · {alert.ip} · {alert.check}</p>
          </div>
          <dl className={styles.alertFacts}>
            <div><dt>Observed</dt><dd>{alert.observed}</dd></div>
            <div><dt>Threshold</dt><dd>{alert.threshold}</dd></div>
            <div><dt>Source</dt><dd>{alert.source}</dd></div>
            <div><dt>Triggered</dt><dd title={triggeredAt}>{triggeredAt}</dd></div>
          </dl>
          <div className={styles.analysisActions}>
            <button type="button" className={view === "indicate" ? styles.selectedAnalysis : ""} onClick={() => { setView("indicate"); void ensureAnalysis(); }} disabled={state.status === "loading"}>
              What does this alert indicate?
            </button>
            <button type="button" className={view === "check" ? styles.selectedAnalysis : ""} onClick={() => { setView("check"); void ensureAnalysis(); }} disabled={state.status === "loading"}>
              What should I check first?
            </button>
            <button className={styles.copyButton} type="button" onClick={copyAlertContext} aria-label="Copy alert context">
              {copied ? <Check size={15} aria-hidden="true" /> : <span aria-hidden="true">⧉</span>}
              <span>{copied ? "Copied" : "Copy context"}</span>
            </button>
          </div>
        </section>

        {state.status === "loading" && <p className={styles.analysisStatus} role="status">Analyzing... this can take up to a minute</p>}
        {state.status === "error" && (
          <div className={styles.analysisError} role="alert">
            <p>Analysis failed. Check that the local AI service is running.</p>
            <button type="button" onClick={() => void ensureAnalysis()}>Retry</button>
          </div>
        )}
        {state.status === "done" && state.data?.aiAvailable === false && (
          <div className={styles.fallback} role="status">
            <p>{state.data.fallbackText}</p>
            <small>AI analysis unavailable</small>
          </div>
        )}
        {state.status === "done" && state.data?.aiAvailable === true && state.data.analysis && view && (
          <section className={styles.analysisResult} aria-label="Alert analysis">
            {view === "indicate" ? (
              <>
                <p className={styles.summary}>{state.data.analysis.summary}</p>
                <ol className={styles.analysisList}>
                  {state.data.analysis.likely_causes.map((item, index) => (
                    <li key={`${item.cause}-${index}`}>
                      <strong>{item.cause}</strong>
                      {item.hypothesis && <span className={styles.hypothesis}>hypothesis</span>}
                      <p>{item.evidence}</p>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <ol className={styles.analysisList}>
                {state.data.analysis.recommended_actions.map((item, index) => (
                  <li key={`${item.action}-${index}`}>
                    <strong>{item.action}</strong>
                    {item.command !== null && <code>{item.command}</code>}
                  </li>
                ))}
              </ol>
            )}
            <span className={styles.confidence}>Confidence: {state.data.analysis.confidence}</span>
            {state.data.analysis.missing_data.length > 0 && (
              <div className={styles.missingData}>
                <strong>Missing data</strong>
                <ul>{state.data.analysis.missing_data.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
              </div>
            )}
          </section>
        )}

        {messages.length > 0 && (
          <ol className={styles.messages} aria-label="Conversation">
            {messages.map((message) => (
              <li className={message.role === "user" ? styles.userMessage : styles.assistantMessage} key={message.id} role={message.pending ? "status" : undefined}>
                {message.role === "assistant" && <span className={styles.messageIcon}><Bot size={16} aria-hidden="true" /></span>}
                <div>
                  {message.role === "assistant" && <small>AI assistant</small>}
                  <p>{message.pending ? "Thinking..." : message.text}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
        {failedChat && (
          <div className={styles.analysisError} role="alert">
            <p>Couldn't send your message. Please try again.</p>
            <button type="button" onClick={() => void send(failedChat.question, failedChat)}>Retry</button>
          </div>
        )}
      </div>

      <div className={styles.composerArea}>
        {notice && <p className={styles.notice} role="status">{notice}</p>}
        <form className={styles.composer} onSubmit={handleSubmit}>
          <label className={styles.srOnly} htmlFor="alert-chat-message">Message about this alert</label>
          <textarea
            id="alert-chat-message"
            ref={textarea}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask anything about this alert…"
            rows={1}
            disabled={busy}
          />
          <div className={styles.composerFooter}>
            <span>{connected ? "Model connected" : "Model not connected"}</span>
            <button type="submit" disabled={!draft.trim() || busy} aria-label="Send message">
              <ArrowUp size={17} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </form>
        <p className={styles.disclaimer}>AI analysis can be wrong. Verify recommendations against your monitoring data.</p>
      </div>
    </div>
  );
}
