import { getAcaApiOrigin } from "./acaConfig.ts";
import type { AcaSession } from "./acaEmail";

const SESSION_TOKEN = /^nexa_m1_[A-Za-z0-9_-]{43}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MESSAGE_BYTES = 12_000;
const MAX_EVENT_BYTES = 32_768;
export const MAX_ACA_ACTIVITY_ITEMS = 100;
const ACA_HISTORY_PAGE_LIMIT = 20;
const ACA_HISTORY_MESSAGE_CHARS = 6_000;
const BACKGROUND_RUN_BUDGETS = [300, 900, 1800] as const;

export type AcaChatEvent =
  | { type: "conversation"; conversationId: string; turnId?: string }
  | { type: "status"; phase: string }
  | { type: "progress"; phase: string }
  | { type: "queued"; conversationId: string; runId: string; status: "queued"; maxRunSeconds?: number }
  | AcaChatToolActivity
  | { type: "delta"; text: string }
  | {
      type: "done";
      conversationId: string;
      backgroundRun?: boolean;
      runId?: string;
      maxRunSeconds?: number;
      provider?: string;
      model?: string;
      source?: string;
      complete?: boolean;
      matchedCount?: number;
      includedCount?: number;
      hasMore?: boolean;
      lastSyncAt?: string | null;
    }
  | { type: "error"; message: string; code?: string };

export type AcaChatToolActivity = {
  type: "tool";
  id: string;
  state: "started" | "completed" | "unknown";
  label: string;
  startedAtMs?: number;
  ok?: boolean;
  errorCode?: string;
  durationMs?: number;
};

export type AcaBackgroundRunStatus =
  | "queued" | "running" | "pause_requested" | "paused" | "cancel_requested" | "completed" | "failed"
  | "canceled" | "interrupted" | "outcome_unknown";

export type AcaBackgroundFollowUp = {
  id: string;
  status: "queued" | "promoted" | "blocked" | "canceled";
  content: string | null;
  promotedRunId: string | null;
  lastErrorCode: string | null;
};

export type AcaBackgroundRun = {
  id: string;
  turnId: string;
  status: AcaBackgroundRunStatus;
  canCancel: boolean;
  canPause: boolean;
  canResume: boolean;
  maxRunSeconds: number;
  startedAt?: string;
  toolActivity: AcaChatToolActivity[];
  followUp?: AcaBackgroundFollowUp;
  outputText?: string;
  errorCode?: string;
};

export function acaErrorExplanation(errorCode?: string): string {
  switch (errorCode) {
    case "agent_inactive":
      return "This assistant is paused. Reactivate it before asking it to use connected tools.";
    case "authorization_unavailable":
      return "Access could not be confirmed. Check the connected account and permissions.";
    case "mcp_gateway_disabled":
      return "MCP tools are unavailable on this server.";
    case "mcp_tool_not_enabled":
      return "This MCP tool is no longer enabled for this assistant.";
    case "mcp_schema_changed":
      return "This MCP tool changed. Refresh its configuration before trying again.";
    case "mcp_remote_tool_error":
      return "The connected MCP service reported that the step failed.";
    case "tool_outcome_unknown":
      return "The action may have reached the connected service. Check its status before retrying.";
    case "run_budget_exhausted":
      return "The run reached its time limit. Review completed steps before resuming.";
    case "user_paused":
      return "The run was paused at a safe step.";
    case "user_canceled":
      return "The run was canceled. Check any pending action before repeating it.";
    default:
      return "Review the assistant activity and connected service before retrying.";
  }
}

export type AcaBackgroundState = { conversationId: string; run: AcaBackgroundRun | null; followUpsEnabled: boolean };
export type AcaTurnActivity = {
  turnId: string;
  status: "running" | "completed" | "interrupted" | "failed";
  cursor: string;
  toolActivity: AcaChatToolActivity[];
  outputText?: string;
};
export type AcaTurnActivitySnapshot = { conversationId: string; activity: AcaTurnActivity | null };
export type AcaConversationHistoryMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  truncated: boolean;
};
export type AcaConversationHistoryPage = {
  conversationId: string;
  messages: AcaConversationHistoryMessage[];
  hasMore: boolean;
  nextBeforeMessageId: string | null;
};
export type AcaChatConversationSummary = {
  id: string;
  organizationId: string;
  agentId: string;
  channel: "chat";
  subject: string | null;
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string | null;
  activeRunStatus?: "queued" | "running" | "pause_requested" | "paused" | "cancel_requested";
  followUpStatus?: "queued" | "promoted";
  needsMcpReview?: boolean;
};
export type AcaMcpToolApprovalStatus = "pending" | "executing" | "completed" | "rejected" | "expired" | "failed" | "outcome_unknown";
export type AcaMcpToolApprovalReconciliation = "confirmed_applied" | "confirmed_not_applied";
export type AcaMcpToolApproval = {
  id: string;
  remoteToolName: string;
  toolName: string;
  status: AcaMcpToolApprovalStatus;
  requestedAt: string;
  expiresAt: string;
  toolDescription?: string;
  reconciliationStatus?: AcaMcpToolApprovalReconciliation;
  reconciledAt?: string;
  input?: Record<string, unknown>;
  result?: unknown;
};
export type AcaMcpApprovalDecisionType = "approve" | "reject" | "reconcile_applied" | "reconcile_not_applied";
export type AcaMcpApprovalDecision = { status: AcaMcpToolApprovalStatus; reconciliationStatus?: AcaMcpToolApprovalReconciliation; message?: string; result?: unknown };

export class AcaChatRequestError extends Error {
  readonly httpStatus: number;
  constructor(httpStatus: number, message: string) {
    super(message);
    this.name = "AcaChatRequestError";
    this.httpStatus = httpStatus;
  }
}

function validString(value: unknown, maxLength = 200): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maxLength;
}

function activityStartTimeMs(value: Record<string, unknown>): number | undefined {
  if (typeof value.startedAtMs === "number" && Number.isSafeInteger(value.startedAtMs) && value.startedAtMs >= 0) {
    return value.startedAtMs;
  }
  if (typeof value.createdAt === "string" && value.createdAt.length <= 80) {
    const parsed = Date.parse(value.createdAt);
    if (Number.isSafeInteger(parsed) && parsed >= 0) return parsed;
  }
  return undefined;
}

function quarantineUnsettledToolActivity(
  activities: readonly AcaChatToolActivity[],
  turnStillRunning: boolean,
): AcaChatToolActivity[] {
  if (turnStillRunning) return [...activities];
  return activities.map(activity => activity.state === "started"
    ? { ...activity, state: "unknown" }
    : activity);
}

function eventFromPayload(eventName: string, value: unknown): AcaChatEvent {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("ACA returned a malformed chat event.");
  }
  const payload = value as Record<string, unknown>;
  switch (eventName) {
    case "conversation":
      if (typeof payload.conversationId !== "string" || !UUID.test(payload.conversationId)) {
        throw new Error("ACA returned a malformed conversation event.");
      }
      if (payload.turnId !== undefined && (typeof payload.turnId !== "string" || !UUID.test(payload.turnId))) {
        throw new Error("ACA returned a malformed conversation event.");
      }
      return { type: "conversation", conversationId: payload.conversationId,
        ...(typeof payload.turnId === "string" ? { turnId: payload.turnId } : {}) };
    case "status":
    case "progress":
      if (!validString(payload.phase, 80)) throw new Error("ACA returned a malformed chat status event.");
      return { type: eventName, phase: payload.phase };
    case "tool":
      if (typeof payload.id !== "string" || !UUID.test(payload.id) ||
          (payload.state !== "started" && payload.state !== "completed") ||
          !validString(payload.label, 140)) {
        throw new Error("ACA returned a malformed tool activity event.");
      }
      if (payload.state === "completed" && typeof payload.ok !== "boolean") {
        throw new Error("ACA returned incomplete tool activity metadata.");
      }
      if (payload.startedAtMs !== undefined && (!Number.isSafeInteger(payload.startedAtMs) || Number(payload.startedAtMs) < 0)) {
        throw new Error("ACA returned malformed tool activity start time.");
      }
      if (payload.errorCode !== undefined && (typeof payload.errorCode !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(payload.errorCode))) {
        throw new Error("ACA returned malformed tool activity metadata.");
      }
      if (payload.durationMs !== undefined && (!Number.isSafeInteger(payload.durationMs) || Number(payload.durationMs) < 0 || Number(payload.durationMs) > 600_000)) {
        throw new Error("ACA returned malformed tool activity duration.");
      }
      return {
        type: "tool", id: payload.id, state: payload.state, label: payload.label,
        ...(typeof payload.startedAtMs === "number" ? { startedAtMs: payload.startedAtMs } : {}),
        ...(typeof payload.ok === "boolean" ? { ok: payload.ok } : {}),
        ...(typeof payload.errorCode === "string" ? { errorCode: payload.errorCode } : {}),
        ...(typeof payload.durationMs === "number" ? { durationMs: payload.durationMs } : {}),
      };
    case "queued":
      if (typeof payload.conversationId !== "string" || !UUID.test(payload.conversationId) ||
          typeof payload.runId !== "string" || !UUID.test(payload.runId) || payload.status !== "queued") {
        throw new Error("ACA returned a malformed background run event.");
      }
      if (payload.maxRunSeconds !== undefined && (!Number.isSafeInteger(payload.maxRunSeconds) ||
          Number(payload.maxRunSeconds) < 60 || Number(payload.maxRunSeconds) > 3600)) {
        throw new Error("ACA returned malformed background run budget metadata.");
      }
      return { type: "queued", conversationId: payload.conversationId, runId: payload.runId, status: "queued",
        ...(typeof payload.maxRunSeconds === "number" ? { maxRunSeconds: payload.maxRunSeconds } : {}) };
    case "delta":
      if (typeof payload.text !== "string" || payload.text.length > MAX_EVENT_BYTES) {
        throw new Error("ACA returned a malformed chat text event.");
      }
      return { type: "delta", text: payload.text };
    case "done": {
      if (typeof payload.conversationId !== "string" || !UUID.test(payload.conversationId)) {
        throw new Error("ACA returned a malformed chat completion event.");
      }
      for (const key of ["provider", "model", "source"] as const) {
        if (payload[key] !== undefined && !validString(payload[key], 120)) {
          throw new Error("ACA returned malformed chat completion metadata.");
        }
      }
      for (const key of ["matchedCount", "includedCount"] as const) {
        if (payload[key] !== undefined && (!Number.isSafeInteger(payload[key]) || Number(payload[key]) < 0)) {
          throw new Error("ACA returned malformed chat coverage metadata.");
        }
      }
      if (payload.complete !== undefined && typeof payload.complete !== "boolean") {
        throw new Error("ACA returned malformed chat completion metadata.");
      }
      if (payload.backgroundRun !== undefined && typeof payload.backgroundRun !== "boolean") {
        throw new Error("ACA returned malformed background run metadata.");
      }
      if (payload.runId !== undefined && (typeof payload.runId !== "string" || !UUID.test(payload.runId))) {
        throw new Error("ACA returned malformed background run metadata.");
      }
      if (payload.maxRunSeconds !== undefined && (!Number.isSafeInteger(payload.maxRunSeconds) ||
          Number(payload.maxRunSeconds) < 60 || Number(payload.maxRunSeconds) > 3600)) {
        throw new Error("ACA returned malformed background run budget metadata.");
      }
      if (payload.hasMore !== undefined && typeof payload.hasMore !== "boolean") {
        throw new Error("ACA returned malformed chat coverage metadata.");
      }
      if (payload.lastSyncAt !== undefined && payload.lastSyncAt !== null &&
          (typeof payload.lastSyncAt !== "string" || payload.lastSyncAt.length > 80)) {
        throw new Error("ACA returned malformed chat sync metadata.");
      }
      return {
        type: "done",
        conversationId: payload.conversationId,
        ...(typeof payload.backgroundRun === "boolean" ? { backgroundRun: payload.backgroundRun } : {}),
        ...(typeof payload.runId === "string" ? { runId: payload.runId } : {}),
        ...(typeof payload.maxRunSeconds === "number" ? { maxRunSeconds: payload.maxRunSeconds } : {}),
        ...(typeof payload.provider === "string" ? { provider: payload.provider } : {}),
        ...(typeof payload.model === "string" ? { model: payload.model } : {}),
        ...(typeof payload.source === "string" ? { source: payload.source } : {}),
        ...(typeof payload.complete === "boolean" ? { complete: payload.complete } : {}),
        ...(typeof payload.matchedCount === "number" ? { matchedCount: payload.matchedCount } : {}),
        ...(typeof payload.includedCount === "number" ? { includedCount: payload.includedCount } : {}),
        ...(typeof payload.hasMore === "boolean" ? { hasMore: payload.hasMore } : {}),
        ...(payload.lastSyncAt === null || typeof payload.lastSyncAt === "string"
          ? { lastSyncAt: payload.lastSyncAt }
          : {}),
      };
    }
    case "error":
      if (!validString(payload.message, 2000)) throw new Error("ACA returned a malformed chat error event.");
      if (payload.code !== undefined && !validString(payload.code, 120)) {
        throw new Error("ACA returned malformed chat error metadata.");
      }
      return { type: "error", message: payload.message, ...(typeof payload.code === "string" ? { code: payload.code } : {}) };
    default:
      throw new Error("ACA returned an unsupported chat event.");
  }
}

function validateSession(session: AcaSession): string {
  const origin = getAcaApiOrigin();
  if (!session || session.version !== 1 || session.origin !== origin ||
      typeof session.token !== "string" || !SESSION_TOKEN.test(session.token) ||
      !Number.isFinite(Date.parse(session.expiresAt)) || Date.parse(session.expiresAt) <= Date.now()) {
    throw new Error("ACA session is invalid or expired. Reconnect your ACA account.");
  }
  return origin;
}

function validateScope(session: AcaSession, input: {
  organizationId: string;
  agentId: string;
  conversationId?: string;
}): string {
  const origin = validateSession(session);
  if (!UUID.test(input.organizationId) || !UUID.test(input.agentId) ||
      (input.conversationId !== undefined && !UUID.test(input.conversationId))) {
    throw new Error("Select a valid ACA organization and agent before starting Chat.");
  }
  if (session.organizationId !== input.organizationId || session.agentId !== input.agentId) {
    throw new Error("The selected ACA organization or agent does not match this session. Refresh ACA settings.");
  }
  return origin;
}

function validateRequest(session: AcaSession, input: {
  organizationId: string;
  agentId: string;
  conversationId?: string;
  message: string;
  runInBackground?: boolean;
  runBudgetSeconds?: number;
}): string {
  const origin = validateScope(session, input);
  if (typeof input.message !== "string" || !input.message.trim() ||
      new TextEncoder().encode(input.message).byteLength > MAX_MESSAGE_BYTES) {
    throw new Error("ACA chat message is empty or too large.");
  }
  if (input.runInBackground !== undefined && typeof input.runInBackground !== "boolean") {
    throw new Error("ACA background preference is invalid.");
  }
  if (input.runBudgetSeconds !== undefined &&
      (input.runInBackground !== true || !BACKGROUND_RUN_BUDGETS.includes(input.runBudgetSeconds as typeof BACKGROUND_RUN_BUDGETS[number]))) {
    throw new Error("Choose a background time budget of 5, 15, or 30 minutes.");
  }
  return origin;
}

function httpError(status: number, payload?: unknown): AcaChatRequestError {
  if (status === 401) return new AcaChatRequestError(401, "ACA session expired or is invalid. Reconnect your ACA account.");
  if (status === 403) return new AcaChatRequestError(403, "ACA denied access to this organization, agent, or operation.");
  if (status === 404) return new AcaChatRequestError(404, "ACA mobile Chat is not enabled on this server.");
  if (status === 409 && payload && typeof payload === "object" && !Array.isArray(payload) &&
      (payload as Record<string, unknown>).error === "conversation_turn_busy") {
    return new AcaChatRequestError(409, "An ACA task is already active in this conversation. Wait for it to finish or cancel it before starting another.");
  }
  return new AcaChatRequestError(status, `ACA chat request unavailable (HTTP ${status}).`);
}

/** Stream one authorized ACA Chat turn. Provider selection and all business
 * services stay server-side; this client sends only scope selectors and text.
 */
export async function streamAcaChatTurn(
  session: AcaSession,
  input: {
    organizationId: string;
    agentId: string;
    conversationId?: string;
    message: string;
    runInBackground?: boolean;
    runBudgetSeconds?: number;
    signal: AbortSignal;
  },
  onEvent: (event: AcaChatEvent) => void,
): Promise<void> {
  if (input.signal.aborted) return;
  const origin = validateRequest(session, input);
  const body = JSON.stringify({
    organizationId: input.organizationId,
    agentId: input.agentId,
    ...(input.conversationId ? { conversationId: input.conversationId } : {}),
    message: input.message.trim(),
    ...(input.runInBackground === true ? { runInBackground: true, runBudgetSeconds: input.runBudgetSeconds ?? 900 } : {}),
  });

  let response: Response;
  try {
    response = await fetch(`${origin}/api/chat/stream`, {
      method: "POST",
      headers: {
        Accept: "text/event-stream",
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.token}`,
      },
      credentials: "omit",
      redirect: "error",
      body,
      signal: input.signal,
    });
  } catch {
    if (input.signal.aborted) return;
    throw new Error("ACA chat connection is unavailable.");
  }
  if (!response.ok) throw httpError(response.status, await response.json().catch(() => null));
  if (!/^text\/event-stream(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")) {
    throw new Error("ACA returned an unsupported chat response.");
  }
  if (!response.body) throw new Error("ACA returned an empty chat stream.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const encoder = new TextEncoder();
  let pending = "";
  let eventName = "";
  let dataLines: string[] = [];
  let frameBytes = 0;
  let terminal = false;

  const resetFrame = () => {
    eventName = "";
    dataLines = [];
    frameBytes = 0;
  };

  const dispatchFrame = (): boolean => {
    if (!eventName && dataLines.length === 0) {
      resetFrame();
      return false;
    }
    if (!eventName || dataLines.length === 0) throw new Error("ACA returned an incomplete chat event.");
    let payload: unknown;
    try {
      payload = JSON.parse(dataLines.join("\n")) as unknown;
    } catch {
      throw new Error("ACA returned malformed chat event data.");
    }
    const event = eventFromPayload(eventName, payload);
    onEvent(event);
    terminal = event.type === "done" || event.type === "error";
    resetFrame();
    return terminal || input.signal.aborted;
  };

  const processLine = (line: string): boolean => {
    frameBytes += encoder.encode(line).byteLength + 1;
    if (frameBytes > MAX_EVENT_BYTES) throw new Error("ACA chat event is too large.");
    if (line === "") return dispatchFrame();
    if (line.startsWith(":")) return false;
    const separator = line.indexOf(":");
    const field = separator < 0 ? line : line.slice(0, separator);
    let value = separator < 0 ? "" : line.slice(separator + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") eventName = value;
    else if (field === "data") dataLines.push(value);
    return false;
  };

  try {
    while (!terminal && !input.signal.aborted) {
      const { done, value } = await reader.read();
      if (done) {
        pending += decoder.decode();
        break;
      }
      pending += decoder.decode(value, { stream: true });
      let newline = pending.indexOf("\n");
      let stop = false;
      while (newline >= 0) {
        const line = pending.slice(0, newline).replace(/\r$/, "");
        pending = pending.slice(newline + 1);
        if (processLine(line)) {
          stop = true;
          break;
        }
        newline = pending.indexOf("\n");
      }
      if (stop) break;
      if (encoder.encode(pending).byteLength + frameBytes > MAX_EVENT_BYTES) {
        throw new Error("ACA chat event is too large.");
      }
    }

    if (input.signal.aborted) return;
    if (!terminal) {
      if (pending) processLine(pending.replace(/\r$/, ""));
      if (!terminal && (eventName || dataLines.length)) dispatchFrame();
    }
    if (!terminal) throw new Error("ACA chat stream ended before completion.");
  } catch (error) {
    if (input.signal.aborted) return;
    throw error;
  } finally {
    try {
      if (!terminal || input.signal.aborted) await reader.cancel();
    } catch { /* A closed/aborted stream has no remaining reader to cancel. */ }
    try { reader.releaseLock(); } catch { /* The stream already released its lock. */ }
  }
}

function validBackgroundStatus(value: unknown): value is AcaBackgroundRunStatus {
  return value === "queued" || value === "running" || value === "pause_requested" || value === "paused" || value === "cancel_requested" ||
    value === "completed" || value === "failed" || value === "canceled" ||
    value === "interrupted" || value === "outcome_unknown";
}

function followUpFromPayload(value: unknown): AcaBackgroundFollowUp {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("ACA returned malformed queued follow-up metadata.");
  const followUp = value as Record<string, unknown>;
  if (typeof followUp.id !== "string" || !UUID.test(followUp.id) ||
      !["queued", "promoted", "blocked", "canceled"].includes(String(followUp.status)) ||
      !(followUp.content === null || typeof followUp.content === "string" && followUp.content.length <= 20_000) ||
      !(followUp.promotedRunId === null || typeof followUp.promotedRunId === "string" && UUID.test(followUp.promotedRunId)) ||
      !(followUp.lastErrorCode === null || typeof followUp.lastErrorCode === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(followUp.lastErrorCode))) {
    throw new Error("ACA returned malformed queued follow-up metadata.");
  }
  return {
    id: followUp.id, status: followUp.status as AcaBackgroundFollowUp["status"],
    content: followUp.content as string | null, promotedRunId: followUp.promotedRunId as string | null,
    lastErrorCode: followUp.lastErrorCode as string | null,
  };
}

function backgroundRunFromPayload(value: unknown, activityValue: unknown): AcaBackgroundRun {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("ACA returned malformed background run status.");
  const run = value as Record<string, unknown>;
  if (typeof run.id !== "string" || !UUID.test(run.id) || typeof run.turnId !== "string" || !UUID.test(run.turnId) ||
      run.id !== run.turnId || !validBackgroundStatus(run.status) || typeof run.canCancel !== "boolean") {
    throw new Error("ACA returned malformed background run status.");
  }
  if (run.canResume !== undefined && typeof run.canResume !== "boolean") throw new Error("ACA returned malformed background resume metadata.");
  if (run.canPause !== undefined && typeof run.canPause !== "boolean") throw new Error("ACA returned malformed background pause metadata.");
  if (run.maxRunSeconds !== undefined && (!Number.isSafeInteger(run.maxRunSeconds) || Number(run.maxRunSeconds) < 60 || Number(run.maxRunSeconds) > 3600)) {
    throw new Error("ACA returned malformed background run budget metadata.");
  }
  if (run.startedAt !== undefined && run.startedAt !== null &&
      (typeof run.startedAt !== "string" || run.startedAt.length > 80 || !Number.isFinite(Date.parse(run.startedAt)))) {
    throw new Error("ACA returned malformed background run start metadata.");
  }
  if (run.outputText !== undefined && (typeof run.outputText !== "string" || run.outputText.length > 30_000)) {
    throw new Error("ACA returned an oversized background result.");
  }
  if (run.errorCode !== undefined && (typeof run.errorCode !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(run.errorCode))) {
    throw new Error("ACA returned malformed background run metadata.");
  }
  const followUp = run.followUp === undefined ? undefined : followUpFromPayload(run.followUp);
  const activity = activityValue && typeof activityValue === "object" && !Array.isArray(activityValue)
    ? activityValue as Record<string, unknown> : {};
  const events = Array.isArray(activity.events) ? activity.events : [];
  if (events.length > 100) throw new Error("ACA returned too much background activity.");
  const toolActivity: AcaChatToolActivity[] = [];
  for (const item of events) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const event = item as Record<string, unknown>;
    if (event.type !== "tool") continue;
    if (typeof event.activityId !== "string" || !UUID.test(event.activityId) ||
        (event.state !== "started" && event.state !== "tool_completed") || !validString(event.label, 140)) {
      throw new Error("ACA returned malformed background tool activity.");
    }
    if (event.state === "tool_completed" && typeof event.ok !== "boolean") {
      throw new Error("ACA returned incomplete background tool activity.");
    }
    if (event.errorCode !== undefined && (typeof event.errorCode !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(event.errorCode))) {
      throw new Error("ACA returned malformed background tool activity.");
    }
    if (event.durationMs !== undefined && (!Number.isSafeInteger(event.durationMs) || Number(event.durationMs) < 0 || Number(event.durationMs) > 600_000)) {
      throw new Error("ACA returned malformed background tool activity.");
    }
    const startedAtMs = event.state === "started" ? activityStartTimeMs(event) : undefined;
    const existing = toolActivity.findIndex((candidate) => candidate.id === event.activityId);
    const parsed: AcaChatToolActivity = {
      type: "tool", id: event.activityId,
      state: event.state === "started" ? "started" : "completed", label: event.label,
      ...(startedAtMs !== undefined ? { startedAtMs } : {}),
      ...(typeof event.ok === "boolean" ? { ok: event.ok } : {}),
      ...(typeof event.errorCode === "string" ? { errorCode: event.errorCode } : {}),
      ...(typeof event.durationMs === "number" ? { durationMs: event.durationMs } : {}),
    };
    if (existing < 0) toolActivity.push(parsed); else toolActivity[existing] = parsed;
  }
  return {
    id: run.id, turnId: run.turnId, status: run.status, canCancel: run.canCancel,
    canPause: run.canPause === true, canResume: run.canResume === true,
    maxRunSeconds: typeof run.maxRunSeconds === "number" ? run.maxRunSeconds : 900,
    ...(typeof run.startedAt === "string" ? { startedAt: run.startedAt } : {}),
    toolActivity: quarantineUnsettledToolActivity(toolActivity,
      run.status === "running" || run.status === "pause_requested" || run.status === "cancel_requested")
      .slice(-MAX_ACA_ACTIVITY_ITEMS),
    ...(followUp ? { followUp } : {}),
    ...(typeof run.outputText === "string" ? { outputText: run.outputText } : {}),
    ...(typeof run.errorCode === "string" ? { errorCode: run.errorCode } : {}),
  };
}

function turnActivityFromPayload(value: unknown): AcaTurnActivity | null {
  if (value === null || value === undefined) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("ACA returned malformed turn activity.");
  }
  const activity = value as Record<string, unknown>;
  if (typeof activity.turnId !== "string" || !UUID.test(activity.turnId) ||
      !["running", "completed", "interrupted", "failed"].includes(String(activity.status)) ||
      typeof activity.cursor !== "string" || !/^\d{1,32}$/.test(activity.cursor) ||
      (activity.outputText !== undefined && (typeof activity.outputText !== "string" || activity.outputText.length > 30_000)) ||
      !Array.isArray(activity.events) || activity.events.length > 100) {
    throw new Error("ACA returned malformed turn activity.");
  }
  const toolActivity: AcaChatToolActivity[] = [];
  for (const item of activity.events) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const event = item as Record<string, unknown>;
    if (event.type !== "tool") continue;
    if (typeof event.activityId !== "string" || !UUID.test(event.activityId) ||
        (event.state !== "started" && event.state !== "tool_completed") || !validString(event.label, 140)) {
      throw new Error("ACA returned malformed turn tool activity.");
    }
    if (event.state === "tool_completed" && typeof event.ok !== "boolean") {
      throw new Error("ACA returned incomplete turn tool activity.");
    }
    if (event.errorCode !== undefined && (typeof event.errorCode !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(event.errorCode))) {
      throw new Error("ACA returned malformed turn tool activity metadata.");
    }
    if (event.durationMs !== undefined && (!Number.isSafeInteger(event.durationMs) || Number(event.durationMs) < 0 || Number(event.durationMs) > 600_000)) {
      throw new Error("ACA returned malformed turn tool activity duration.");
    }
    const startedAtMs = event.state === "started" ? activityStartTimeMs(event) : undefined;
    const parsed: AcaChatToolActivity = {
      type: "tool", id: event.activityId,
      state: event.state === "started" ? "started" : "completed", label: event.label,
      ...(startedAtMs !== undefined ? { startedAtMs } : {}),
      ...(typeof event.ok === "boolean" ? { ok: event.ok } : {}),
      ...(typeof event.errorCode === "string" ? { errorCode: event.errorCode } : {}),
      ...(typeof event.durationMs === "number" ? { durationMs: event.durationMs } : {}),
    };
    const existing = toolActivity.findIndex(candidate => candidate.id === parsed.id);
    if (existing < 0) toolActivity.push(parsed); else toolActivity[existing] = parsed;
  }
  return {
    turnId: activity.turnId,
    status: activity.status as AcaTurnActivity["status"],
    cursor: activity.cursor,
    toolActivity: quarantineUnsettledToolActivity(toolActivity, activity.status === "running")
      .slice(-MAX_ACA_ACTIVITY_ITEMS),
    ...(typeof activity.outputText === "string" ? { outputText: activity.outputText } : {}),
  };
}

async function requestRunJson(
  session: AcaSession,
  url: string,
  init: RequestInit,
  maxResponseBytes = 280_000,
  responseLabel = "background task",
): Promise<unknown> {
  validateSession(session);
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${session.token}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      credentials: "omit",
      redirect: "error",
    });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new Error(`ACA ${responseLabel} connection is unavailable.`);
  }
  if (!response.ok) throw httpError(response.status);
  if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")) {
    throw new Error("ACA returned an unsupported JSON response.");
  }
  const body = await response.text();
  if (new TextEncoder().encode(body).byteLength > maxResponseBytes) throw new Error(`ACA ${responseLabel} response is too large.`);
  try { return JSON.parse(body) as unknown; }
  catch { throw new Error("ACA returned malformed JSON data."); }
}

const MCP_APPROVAL_STATUSES = new Set<AcaMcpToolApprovalStatus>([
  "pending", "executing", "completed", "rejected", "expired", "failed", "outcome_unknown",
]);
const MCP_RECONCILIATION_STATUSES = new Set<AcaMcpToolApprovalReconciliation>(["confirmed_applied", "confirmed_not_applied"]);

function mcpApprovalUrl(origin: string, agentId: string, input: { organizationId: string; conversationId: string; approvalId?: string }): string {
  const params = new URLSearchParams({ organizationId: input.organizationId, conversationId: input.conversationId,
    ...(input.approvalId ? { approvalId: input.approvalId } : {}) });
  return `${origin}/api/agents/${agentId}/mcp/approvals?${params.toString()}`;
}

function mcpApprovalsFromPayload(value: unknown, expectedConversationId: string): AcaMcpToolApproval[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("ACA returned malformed MCP approval data.");
  const rows = (value as Record<string, unknown>).approvals;
  if (!Array.isArray(rows) || rows.length > 20) throw new Error("ACA returned malformed MCP approval data.");
  return rows.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("ACA returned a malformed MCP approval.");
    const item = row as Record<string, unknown>;
    if (typeof item.id !== "string" || !UUID.test(item.id) || item.conversationId !== expectedConversationId ||
        typeof item.remoteToolName !== "string" || !validString(item.remoteToolName, 200) ||
        typeof item.toolName !== "string" || !validString(item.toolName, 120) ||
        typeof item.status !== "string" || !MCP_APPROVAL_STATUSES.has(item.status as AcaMcpToolApprovalStatus) ||
        typeof item.requestedAt !== "string" || item.requestedAt.length > 80 || !Number.isFinite(Date.parse(item.requestedAt)) ||
        typeof item.expiresAt !== "string" || item.expiresAt.length > 80 || !Number.isFinite(Date.parse(item.expiresAt)) ||
        (item.toolDescription !== undefined && !validString(item.toolDescription, 500))) {
      throw new Error("ACA returned a malformed MCP approval.");
    }
    if ((item.reconciliationStatus !== undefined && (typeof item.reconciliationStatus !== "string" ||
          !MCP_RECONCILIATION_STATUSES.has(item.reconciliationStatus as AcaMcpToolApprovalReconciliation))) ||
        (item.reconciledAt !== undefined && (typeof item.reconciledAt !== "string" || item.reconciledAt.length > 80 || !Number.isFinite(Date.parse(item.reconciledAt))))) {
      throw new Error("ACA returned malformed MCP reconciliation data.");
    }
    if (item.input !== undefined && (!item.input || typeof item.input !== "object" || Array.isArray(item.input) ||
        new TextEncoder().encode(JSON.stringify(item.input)).byteLength > 256_000)) {
      throw new Error("ACA returned malformed MCP approval arguments.");
    }
    if (item.result !== undefined && new TextEncoder().encode(JSON.stringify(item.result)).byteLength > 256_000) {
      throw new Error("ACA returned an oversized MCP approval result.");
    }
    return {
      id: item.id, remoteToolName: item.remoteToolName, toolName: item.toolName,
      status: item.status as AcaMcpToolApprovalStatus, requestedAt: item.requestedAt, expiresAt: item.expiresAt,
      ...(typeof item.toolDescription === "string" ? { toolDescription: item.toolDescription } : {}),
      ...(typeof item.reconciliationStatus === "string" ? { reconciliationStatus: item.reconciliationStatus as AcaMcpToolApprovalReconciliation } : {}),
      ...(typeof item.reconciledAt === "string" ? { reconciledAt: item.reconciledAt } : {}),
      ...(item.input !== undefined ? { input: item.input as Record<string, unknown> } : {}),
      ...(item.result !== undefined ? { result: item.result } : {}),
    };
  });
}

export async function getAcaMcpToolApprovals(session: AcaSession, input: {
  organizationId: string; agentId: string; conversationId: string; approvalId?: string; signal?: AbortSignal;
}): Promise<AcaMcpToolApproval[]> {
  if (input.approvalId !== undefined && !UUID.test(input.approvalId)) throw new Error("ACA MCP approval ID is invalid.");
  const origin = validateScope(session, input);
  const payload = await requestRunJson(session, mcpApprovalUrl(origin, input.agentId, input), {
    method: "GET", cache: "no-store", signal: input.signal,
  }, 1_500_000, "MCP approval status");
  return mcpApprovalsFromPayload(payload, input.conversationId);
}

export async function decideAcaMcpToolApproval(session: AcaSession, input: {
  organizationId: string; agentId: string; conversationId: string; approvalId: string; decision: AcaMcpApprovalDecisionType;
}): Promise<AcaMcpApprovalDecision> {
  if (!UUID.test(input.approvalId) || !["approve", "reject", "reconcile_applied", "reconcile_not_applied"].includes(input.decision)) {
    throw new Error("ACA MCP approval decision is invalid.");
  }
  const origin = validateScope(session, input);
  const payload = await requestRunJson(session, `${origin}/api/agents/${input.agentId}/mcp/approvals`, {
    method: "POST",
    body: JSON.stringify({ organizationId: input.organizationId, conversationId: input.conversationId,
      approvalId: input.approvalId, decision: input.decision }),
  }, 350_000, "MCP approval decision");
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("ACA returned malformed MCP approval decision data.");
  const body = payload as Record<string, unknown>;
  if (typeof body.status !== "string" || !MCP_APPROVAL_STATUSES.has(body.status as AcaMcpToolApprovalStatus) ||
      (body.message !== undefined && (typeof body.message !== "string" || body.message.length > 500)) ||
      (body.reconciliationStatus !== undefined && (typeof body.reconciliationStatus !== "string" ||
        !MCP_RECONCILIATION_STATUSES.has(body.reconciliationStatus as AcaMcpToolApprovalReconciliation))) ||
      (body.result !== undefined && new TextEncoder().encode(JSON.stringify(body.result)).byteLength > 256_000)) {
    throw new Error("ACA returned malformed MCP approval decision data.");
  }
  return { status: body.status as AcaMcpToolApprovalStatus,
    ...(typeof body.reconciliationStatus === "string" ? { reconciliationStatus: body.reconciliationStatus as AcaMcpToolApprovalReconciliation } : {}),
    ...(typeof body.message === "string" ? { message: body.message } : {}),
    ...(body.result !== undefined ? { result: body.result } : {}) };
}

function historyPageFromPayload(value: unknown, expectedConversationId: string): AcaConversationHistoryPage {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("ACA returned malformed conversation history.");
  const page = value as Record<string, unknown>;
  if (page.conversationId !== expectedConversationId || !Array.isArray(page.messages) ||
      page.messages.length > ACA_HISTORY_PAGE_LIMIT || typeof page.hasMore !== "boolean" ||
      !(page.nextBeforeMessageId === null || typeof page.nextBeforeMessageId === "string" && UUID.test(page.nextBeforeMessageId))) {
    throw new Error("ACA returned malformed conversation history.");
  }
  const seenMessageIds = new Set<string>();
  let previousCreatedAt = Number.NEGATIVE_INFINITY;
  const messages: AcaConversationHistoryMessage[] = page.messages.map((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("ACA returned malformed history message.");
    const message = value as Record<string, unknown>;
    if (typeof message.id !== "string" || !UUID.test(message.id) ||
        (message.role !== "user" && message.role !== "assistant") ||
        typeof message.content !== "string" || message.content.length > ACA_HISTORY_MESSAGE_CHARS ||
        typeof message.createdAt !== "string" || message.createdAt.length > 80 || !Number.isFinite(Date.parse(message.createdAt)) ||
        typeof message.truncated !== "boolean") {
      throw new Error("ACA returned malformed history message.");
    }
    const createdAt = Date.parse(message.createdAt);
    if (seenMessageIds.has(message.id) || createdAt < previousCreatedAt) {
      throw new Error("ACA returned duplicated or out-of-order history messages.");
    }
    seenMessageIds.add(message.id);
    previousCreatedAt = createdAt;
    return {
      id: message.id, role: message.role, content: message.content,
      createdAt: message.createdAt, truncated: message.truncated,
    };
  });
  if (page.hasMore && messages.length === 0) {
    throw new Error("ACA returned a history page without a usable cursor.");
  }
  const expectedCursor = page.hasMore ? messages[0]?.id : null;
  if (page.nextBeforeMessageId !== expectedCursor) throw new Error("ACA returned inconsistent history pagination.");
  return {
    conversationId: expectedConversationId, messages, hasMore: page.hasMore,
    nextBeforeMessageId: page.nextBeforeMessageId as string | null,
  };
}

function historyUrl(origin: string, input: {
  organizationId: string; agentId: string; conversationId: string; beforeMessageId?: string;
}): string {
  const params = new URLSearchParams({
    organizationId: input.organizationId, agentId: input.agentId,
    conversationId: input.conversationId, historyOnly: "true",
    ...(input.beforeMessageId ? { beforeMessageId: input.beforeMessageId } : {}),
  });
  return `${origin}/api/chat/conversation?${params.toString()}`;
}

export async function getAcaConversationHistory(session: AcaSession, input: {
  organizationId: string; agentId: string; conversationId: string; beforeMessageId?: string; signal?: AbortSignal;
}): Promise<AcaConversationHistoryPage> {
  if (!UUID.test(input.conversationId) ||
      (input.beforeMessageId !== undefined && !UUID.test(input.beforeMessageId))) {
    throw new Error("ACA conversation history scope is invalid.");
  }
  const origin = validateScope(session, input);
  const payload = await requestRunJson(session, historyUrl(origin, input), {
    method: "GET", signal: input.signal,
  }, 1_000_000, "conversation history");
  const page = historyPageFromPayload(payload, input.conversationId);
  if (page.messages.some(message => message.id === input.beforeMessageId)) {
    throw new Error("ACA returned a history page that overlaps its cursor.");
  }
  return page;
}

const activeConversationRunStatuses = new Set<AcaChatConversationSummary["activeRunStatus"]>([
  "queued", "running", "pause_requested", "paused", "cancel_requested",
]);
const conversationFollowUpStatuses = new Set<AcaChatConversationSummary["followUpStatus"]>(["queued", "promoted"]);

function conversationSummariesFromPayload(value: unknown, input: {
  organizationId: string; agentId: string;
}): AcaChatConversationSummary[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("ACA returned malformed conversation-list data.");
  const rows = (value as Record<string, unknown>).conversations;
  if (!Array.isArray(rows) || rows.length > 40) throw new Error("ACA returned malformed conversation-list data.");
  const seenIds = new Set<string>();
  return rows.map(value => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("ACA returned a malformed conversation summary.");
    const row = value as Record<string, unknown>;
    const lastMessageAt = row.lastMessageAt;
    const activeRunStatus = row.activeRunStatus;
    const followUpStatus = row.followUpStatus;
    const needsMcpReview = row.needsMcpReview;
    if (typeof row.id !== "string" || !UUID.test(row.id) || seenIds.has(row.id) ||
        row.organizationId !== input.organizationId || row.agentId !== input.agentId || row.channel !== "chat" ||
        !(row.subject === null || typeof row.subject === "string" && row.subject.length <= 200) ||
        typeof row.createdAt !== "string" || row.createdAt.length > 80 || !Number.isFinite(Date.parse(row.createdAt)) ||
        typeof row.updatedAt !== "string" || row.updatedAt.length > 80 || !Number.isFinite(Date.parse(row.updatedAt)) ||
        !(lastMessageAt === null || typeof lastMessageAt === "string" && lastMessageAt.length <= 80 && Number.isFinite(Date.parse(lastMessageAt))) ||
        activeRunStatus !== undefined && !activeConversationRunStatuses.has(activeRunStatus as AcaChatConversationSummary["activeRunStatus"]) ||
        followUpStatus !== undefined && !conversationFollowUpStatuses.has(followUpStatus as AcaChatConversationSummary["followUpStatus"]) ||
        needsMcpReview !== undefined && typeof needsMcpReview !== "boolean") {
      throw new Error("ACA returned a malformed conversation summary.");
    }
    seenIds.add(row.id);
    return {
      id: row.id, organizationId: input.organizationId, agentId: input.agentId, channel: "chat",
      subject: row.subject as string | null, createdAt: row.createdAt, updatedAt: row.updatedAt,
      lastMessageAt: lastMessageAt as string | null,
      ...(activeRunStatus !== undefined ? { activeRunStatus: activeRunStatus as AcaChatConversationSummary["activeRunStatus"] } : {}),
      ...(followUpStatus !== undefined ? { followUpStatus: followUpStatus as AcaChatConversationSummary["followUpStatus"] } : {}),
      ...(needsMcpReview !== undefined ? { needsMcpReview } : {}),
    };
  });
}

export async function listAcaChatConversations(session: AcaSession, input: {
  organizationId: string; agentId: string; signal?: AbortSignal;
}): Promise<AcaChatConversationSummary[]> {
  const origin = validateScope(session, input);
  const params = new URLSearchParams({
    organizationId: input.organizationId,
    agentId: input.agentId,
    conversationsOnly: "true",
  });
  const payload = await requestRunJson(session, `${origin}/api/chat/conversation?${params.toString()}`, {
    method: "GET", signal: input.signal,
  }, 48_000, "conversation list");
  return conversationSummariesFromPayload(payload, input);
}

/** Create an empty, separately persisted ACA chat before Nexa switches the visible conversation. */
export async function createAcaChatConversation(session: AcaSession, input: {
  organizationId: string; agentId: string; currentConversationId?: string;
}): Promise<{ conversationId: string }> {
  if (input.currentConversationId !== undefined && !UUID.test(input.currentConversationId)) {
    throw new Error("ACA current conversation ID is invalid.");
  }
  const origin = validateScope(session, input);
  const payload = await requestRunJson(session, `${origin}/api/chat/conversation`, {
    method: "POST",
    body: JSON.stringify({
      organizationId: input.organizationId,
      agentId: input.agentId,
      ...(input.currentConversationId ? { currentConversationId: input.currentConversationId } : {}),
    }),
  }, 80_000, "new conversation");
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("ACA returned malformed new conversation data.");
  }
  const conversation = (payload as Record<string, unknown>).conversation;
  if (!conversation || typeof conversation !== "object" || Array.isArray(conversation)) {
    throw new Error("ACA returned malformed new conversation data.");
  }
  const row = conversation as Record<string, unknown>;
  if (typeof row.id !== "string" || !UUID.test(row.id) || row.organizationId !== input.organizationId ||
      row.agentId !== input.agentId || row.channel !== "chat") {
    throw new Error("ACA returned a conversation outside the selected organization or assistant.");
  }
  return { conversationId: row.id };
}

function runUrl(origin: string, input: { organizationId: string; agentId: string; conversationId?: string; runId?: string }): string {
  const params = new URLSearchParams({ organizationId: input.organizationId, agentId: input.agentId,
    ...(input.conversationId ? { conversationId: input.conversationId } : {}) });
  return input.runId
    ? `${origin}/api/chat/runs/${input.runId}?${params.toString()}`
    : `${origin}/api/chat/conversation?backgroundOnly=true&${params.toString()}`;
}

function turnActivityUrl(origin: string, input: { organizationId: string; agentId: string; conversationId?: string; turnId?: string; afterCursor?: string }): string {
  const params = new URLSearchParams({ organizationId: input.organizationId, agentId: input.agentId,
    ...(input.conversationId ? { conversationId: input.conversationId } : {}),
    ...(input.turnId ? { turnId: input.turnId } : {}),
    ...(input.afterCursor ? { afterCursor: input.afterCursor } : {}) });
  return `${origin}/api/chat/conversation?activityOnly=true&${params.toString()}`;
}

export async function getLatestAcaTurnActivity(session: AcaSession, input: {
  organizationId: string; agentId: string; conversationId?: string; turnId?: string; afterCursor?: string; signal?: AbortSignal;
}): Promise<AcaTurnActivitySnapshot> {
  if (input.turnId !== undefined && !UUID.test(input.turnId)) throw new Error("ACA turn ID is invalid.");
  if (input.afterCursor !== undefined && !/^(0|[1-9]\d{0,14})$/.test(input.afterCursor)) throw new Error("ACA activity cursor is invalid.");
  const origin = validateScope(session, input);
  const payload = await requestRunJson(session, turnActivityUrl(origin, input), { method: "GET", signal: input.signal });
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("ACA returned malformed turn activity data.");
  }
  const body = payload as Record<string, unknown>;
  const conversation = body.conversation;
  if (!conversation || typeof conversation !== "object" || Array.isArray(conversation) ||
      typeof (conversation as Record<string, unknown>).id !== "string" ||
      !UUID.test((conversation as Record<string, unknown>).id as string)) {
    throw new Error("ACA returned malformed turn activity conversation.");
  }
  return {
    conversationId: (conversation as Record<string, unknown>).id as string,
    activity: turnActivityFromPayload(body.latestTurnActivity),
  };
}

export async function getLatestAcaBackgroundRun(session: AcaSession, input: {
  organizationId: string; agentId: string; conversationId?: string; signal?: AbortSignal;
}): Promise<AcaBackgroundState> {
  const origin = validateScope(session, input);
  const payload = await requestRunJson(session, runUrl(origin, input), { method: "GET", signal: input.signal });
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("ACA returned malformed background task data.");
  const body = payload as Record<string, unknown>;
  const conversation = body.conversation;
  if (!conversation || typeof conversation !== "object" || Array.isArray(conversation) ||
      typeof (conversation as Record<string, unknown>).id !== "string" ||
      !UUID.test((conversation as Record<string, unknown>).id as string)) {
    throw new Error("ACA returned malformed background conversation status.");
  }
  if (body.backgroundFollowupsEnabled !== undefined && typeof body.backgroundFollowupsEnabled !== "boolean")
    throw new Error("ACA returned malformed background follow-up capability.");
  return {
    conversationId: (conversation as Record<string, unknown>).id as string,
    run: body.latestBackgroundRun === null ? null : backgroundRunFromPayload(body.latestBackgroundRun, body.latestTurnActivity),
    followUpsEnabled: body.backgroundFollowupsEnabled === true,
  };
}

export async function getAcaBackgroundRun(session: AcaSession, input: {
  organizationId: string; agentId: string; conversationId: string; runId: string; signal?: AbortSignal;
}): Promise<AcaBackgroundRun> {
  if (!UUID.test(input.runId)) throw new Error("ACA background run ID is invalid.");
  const origin = validateScope(session, input);
  const payload = await requestRunJson(session, runUrl(origin, input), { method: "GET", signal: input.signal });
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("ACA returned malformed background task data.");
  const body = payload as Record<string, unknown>;
  return backgroundRunFromPayload(body.run, body.activity);
}

async function requestAcaBackgroundRunAction(session: AcaSession, input: {
  organizationId: string; agentId: string; conversationId: string; runId: string;
}, action: "cancel" | "pause" | "resume"): Promise<{ status: AcaBackgroundRunStatus; canPause: boolean; canResume: boolean }> {
  if (!UUID.test(input.runId)) throw new Error("ACA background run ID is invalid.");
  const origin = validateScope(session, input);
  const payload = await requestRunJson(session, runUrl(origin, input), {
    method: "POST",
    body: JSON.stringify({ organizationId: input.organizationId, agentId: input.agentId, conversationId: input.conversationId, action }),
  });
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("ACA returned malformed cancellation status.");
  const body = payload as Record<string, unknown>;
  if (body.runId !== input.runId || !validBackgroundStatus(body.status)) throw new Error("ACA returned malformed background control status.");
  if (body.canResume !== undefined && typeof body.canResume !== "boolean") throw new Error("ACA returned malformed background resume metadata.");
  if (body.canPause !== undefined && typeof body.canPause !== "boolean") throw new Error("ACA returned malformed background pause metadata.");
  if (action === "resume" && body.status !== "queued") throw new Error("ACA did not queue the resumed task.");
  if (action === "pause" && body.status !== "paused" && body.status !== "pause_requested") throw new Error("ACA did not pause the task.");
  return { status: body.status, canPause: body.canPause === true, canResume: body.canResume === true };
}

export async function cancelAcaBackgroundRun(session: AcaSession, input: {
  organizationId: string; agentId: string; conversationId: string; runId: string;
}): Promise<{ status: AcaBackgroundRunStatus; canPause: boolean; canResume: boolean }> {
  return requestAcaBackgroundRunAction(session, input, "cancel");
}

export async function pauseAcaBackgroundRun(session: AcaSession, input: {
  organizationId: string; agentId: string; conversationId: string; runId: string;
}): Promise<{ status: AcaBackgroundRunStatus; canPause: boolean; canResume: boolean }> {
  return requestAcaBackgroundRunAction(session, input, "pause");
}

export async function resumeAcaBackgroundRun(session: AcaSession, input: {
  organizationId: string; agentId: string; conversationId: string; runId: string;
}): Promise<{ status: AcaBackgroundRunStatus; canPause: boolean; canResume: boolean }> {
  return requestAcaBackgroundRunAction(session, input, "resume");
}

export async function queueAcaBackgroundFollowUp(session: AcaSession, input: {
  organizationId: string; agentId: string; conversationId: string; runId: string; message: string;
}): Promise<AcaBackgroundFollowUp> {
  if (!UUID.test(input.runId) || !input.message.trim() || new TextEncoder().encode(input.message).byteLength > 12_000)
    throw new Error("ACA follow-up message is empty or too large.");
  const origin = validateScope(session, input);
  const payload = await requestRunJson(session, `${origin}/api/chat/runs/${input.runId}/followup`, {
    method: "POST",
    body: JSON.stringify({ organizationId: input.organizationId, agentId: input.agentId,
      conversationId: input.conversationId, message: input.message.trim() }),
  });
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("ACA returned malformed follow-up status.");
  const body = payload as Record<string, unknown>;
  if (body.status !== "queued" || typeof body.followUpId !== "string" || !UUID.test(body.followUpId))
    throw new Error("ACA did not queue the follow-up.");
  return { id: body.followUpId, status: "queued", content: input.message.trim(), promotedRunId: null, lastErrorCode: null };
}

export async function cancelAcaBackgroundFollowUp(session: AcaSession, input: {
  organizationId: string; agentId: string; conversationId: string; runId: string;
}): Promise<void> {
  if (!UUID.test(input.runId)) throw new Error("ACA background run ID is invalid.");
  const origin = validateScope(session, input);
  const payload = await requestRunJson(session, `${origin}/api/chat/runs/${input.runId}/followup`, {
    method: "DELETE",
    body: JSON.stringify({ organizationId: input.organizationId, agentId: input.agentId, conversationId: input.conversationId }),
  });
  if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
      (payload as Record<string, unknown>).status !== "canceled") throw new Error("ACA did not cancel the queued follow-up.");
}
