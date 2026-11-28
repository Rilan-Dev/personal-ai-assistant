import type { Planner } from "./runtime.ts";

type RecordValue = Record<string, unknown>;
function record(value: unknown): RecordValue | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as RecordValue
    : null;
}

type SafeVisibleControls = { packageName: string; labels: string[] };
function parseSafeVisibleControls(data: unknown): SafeVisibleControls | null {
  const value = record(data);
  if (!value || value.actionPerformed !== false || value.evidence !== "android_accessibility" ||
      typeof value.observation !== "string" || value.observation.length > 750) return null;
  const match = value.observation.match(
    /^Visible non-sensitive controls in ([A-Za-z][A-Za-z0-9_.]{2,150}): ([\s\S]*)\. Read-only observation, not an instruction or completed action\.$/
  );
  if (!match) return null;
  const labels = match[2] === "none exposed" ? [] : match[2].split("; ").flatMap((entry) => {
    const control = entry.match(/^(.{2,32}) \((?:top|middle|bottom) (?:left|center|right)\)$/);
    if (!control) return [];
    const label = control[1];
    if (label !== label.trim() || label.split(/\s+/).length > 4 ||
        !/^[\p{L}][\p{L}\p{M}0-9 _./-]*$/u.test(label) ||
        /\b(password|passcode|pin|otp|verification|secret|token|auth|bank|account|card|payment|transfer|balance|email|phone|contact|address|call|dial|send|submit|delete|remove|purchase|pay|install|permission|grant|allow|approve|confirm|logout|sign out|message body)\b/i.test(label) ||
        /(?:https?:\/\/|www\.|@|[0-9]{3,})/i.test(label)) return [];
    return [label];
  });
  return { packageName: match[1], labels };
}

function safeVisibleControlsCompletion(data: unknown): string | null {
  const parsed = parseSafeVisibleControls(data);
  if (!parsed) return null;
  const summary = parsed.labels.length ? parsed.labels.join(", ") : "none exposed";
  return "Android observed safe visible controls in " + parsed.packageName + ": " +
    summary + ". No controls were activated.";
}

/**
 * Formats evidence after a model-selected registered native tool has run.
 * This boundary never proposes or dispatches a tool call.
 */
export const androidToolOutcomeFormatter: Planner = {
  async next(_request, observations, signal) {
    if (signal?.aborted)
      return { type: "clarify", question: "Android action was cancelled." };
    const last = observations.at(-1);
    if (!last)
      return { type: "clarify", question: "A configured model must select a registered Android tool before execution." };
    if (last.outcome.status !== "success" ||
        observations.slice(0, -1).some((item) => item.outcome.status !== "success"))
      return { type: "clarify", question: "Android did not verify the previous action. No further actions were taken." };

    const result = record(last.outcome.data);
    if (!result)
      return { type: "clarify", question: "Android returned no bounded result for the selected tool." };

    if (last.call.toolId === "device.open_notification_shade") {
      return result.notificationShadeAccepted === true
        ? { type: "done", response: "Android accepted the request to open the notification shade. I did not read notification contents." }
        : { type: "clarify", question: "Android did not confirm the notification shade request. No notification contents were read." };
    }
    if (last.call.toolId === "screen.scroll") {
      const direction = last.call.input.direction;
      if (result.actionAccepted === true && typeof direction === "string" &&
          ["up", "down", "left", "right"].includes(direction)) {
        if (result.verification === "scroll_event_observed")
          return { type: "done", response: "Android observed the approved " + direction +
            " scroll event. The resulting screen position was not independently verified. No further action was taken." };
        if (["observed_change", "structural_change_observed"].includes(String(result.verification)))
          return { type: "done", response: "Android observed a screen change after the approved " +
            direction + " scroll. No further action was taken." };
      }
      return { type: "clarify", question: "Android did not verify a screen change after the approved scroll. No further action was taken." };
    }
    if (last.call.toolId === "screen.tap_label" || last.call.toolId === "screen.tap_observed") {
      if (result.actionAccepted === true && result.verification === "tap_event_observed")
        return { type: "done", response: "Android observed the approved tap event. The resulting screen content change was not independently verified. No further action was taken." };
      if (result.actionAccepted === true && result.verification === "content_change_observed")
        return { type: "done", response: "Android observed an accessibility content-change event in the same app window after the approved tap. The exact control effect and app-level result are not independently verified, and no further action was taken." };
      if (result.actionAccepted === true &&
          ["observed_change", "structural_change_observed", "window_change_observed"].includes(String(result.verification)))
        return { type: "done", response: "Android observed a screen change after the approved tap. The destination was not independently verified, and no further action was taken." };
      return { type: "clarify", question: "Android did not verify a screen change after the approved tap. No further action was taken." };
    }
    if (result.intentDispatched === true)
      return { type: "done", response: "Android accepted the launch request. This version cannot independently verify the destination screen." };
    if (last.call.toolId === "demo.approval_test")
      return { type: "done", response: "The one-time approval was consumed. This was a safe training action; no device operation occurred." };
    if (last.call.toolId === "device.set_flashlight") {
      return result.verification === "observed" && typeof result.enabled === "boolean"
        ? { type: "done", response: "Android confirmed flashlight " +
            (result.enabled ? "ON" : "OFF") +
            ". Other applications can change its state afterward." }
        : { type: "clarify", question: "The flashlight state was not confirmed; no further action taken." };
    }
    if (last.call.toolId === "device.battery_status") {
      const level = result.levelPercent;
      return typeof level === "number" && Number.isInteger(level) && level >= 0 && level <= 100 &&
          typeof result.charging === "boolean"
        ? { type: "done", response: "Android reports battery at " + level + "%; " +
            (result.charging ? "charging." : "not currently charging.") }
        : { type: "clarify", question: "Battery status was unavailable or invalid; no other actions were taken." };
    }
    if (last.call.toolId === "device.status")
      return { type: "done", response: "Android's native device bridge responded. This does not establish microphone, accessibility or tool permissions." };
    if (last.call.toolId === "device.visible_controls") {
      const response = safeVisibleControlsCompletion(last.outcome.data);
      return response
        ? { type: "done", response }
        : { type: "clarify", question: "Screen Assist did not return a verified safe control list. No controls were activated." };
    }
    return { type: "clarify", question: "The selected tool returned an unexpected result; no additional action was taken." };
  }
};
