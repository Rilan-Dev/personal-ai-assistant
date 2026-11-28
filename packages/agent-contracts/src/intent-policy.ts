/**
 * Device-side intent gate. The model can plan, but its output never supplies
 * proof that the owner asked to launch an app or activate hardware.
 *
 * Recognize polite, natural *single action* requests while rejecting mixed,
 * negated and quoted commands. Unknown intents do not become device actions.
 */
export function normalizeNativeRequest(request: string): string | null {
  if (typeof request !== "string" || request.length < 1 || request.length > 350) return null;
  let text = request.toLowerCase().trim().replace(/[.!?]+$/, "").trim();
  text = text.replace(/^hey\s+(?:nexa|assistant)[,!]?\s+/, "").trim();
  // Clauses and negation are never auto-reduced to one side effect.
  if (/[\n;"“”‘’]|(?:\b(?:and|then|also|after|before|while|or|but|without|instead|send|text|message|call|delete|don't|do not|never|not|no)\b)/.test(text))
    return null;
  // Normalize pragmatic owner instructions without treating arbitrary
  // sentences as permission. The prompt must still resolve to ONE exact
  // supported action and the native executor validates it independently.
  const courtesy = /^(?:would you mind (?:please )?|(?:can|could|would|will) you (?:please )?|please )/;
  const hadCourtesy = courtesy.test(text);
  text = text.replace(/^would you mind (?:please )?/, "")
    .replace(/^(?:can|could|would|will) you (?:please )?/, "")
    .replace(/^please /, "").trim()
    .replace(/^i (?:want|need) you to /, "")
    .replace(/^i would like you to /, "")
    .replace(/^i'd like you to /, "").trim()
    .replace(/\s+please$/, "").replace(/\s+for me$/, "").trim();
  // Speech recognition sometimes adds the standalone "I" after "can you
  // please". Never treat an unprompted "I open WhatsApp" statement as an
  // action; only correct that token following an explicit request prefix.
  if (hadCourtesy) text = text.replace(/^i (?=(?:open|launch|start)\b)/, "");
  if (text.startsWith("opening ")) text = "open " + text.slice(8);
  if (text.startsWith("launching ")) text = "launch " + text.slice(10);
  return text;
}

export function parseFlashlightIntent(normalized: string): boolean | null {
  const prefix = normalized.match(/^(?:turn|switch) (on|off) (?:my |the )?(?:phone )?(?:flashlight|torch)$/);
  if (prefix) return prefix[1] === "on";
  const suffix = normalized.match(/^(?:turn|switch) (?:my |the )?(?:phone )?(?:flashlight|torch) (on|off)$/);
  return suffix ? suffix[1] === "on" : null;
}

export function parseChromeSearchIntent(request: string): string | null {
  if (typeof request !== "string" || request.length < 12 || request.length > 250 ||
      /[\n\r;\"“”‘’]/.test(request)) return null;
  let text = request.toLowerCase().trim().replace(/[.!?]+$/, "").trim();
  text = text.replace(/^hey\s+(?:nexa|assistant)[,!]?\s+/, "");
  text = text.replace(/^(?:(?:can|could|would|will) you (?:please )?|please )/, "").trim();
  const m = text.match(/^(?:open|launch|start) (?:my |the )?chrome(?: browser)? and (?:search(?: for)?|look up) ([a-z0-9][a-z0-9 -]{1,89})$/);
  if (!m) return null;
  const query=m[1].trim();
  if (query.length < 3 || /\b(?:send|text|message|call|dial|pay|buy|purchase|delete|remove|grant|install|uninstall|password|otp|stop|cancel|without|never|instead)\b/.test(query)) return null;
  return query;
}

export type NativeOwnerIntent = {
  toolId: "device.status" | "device.battery_status" | "device.storage_status" | "device.inspect_home_apps" | "device.set_flashlight" |
    "device.open_camera" | "device.open_app" | "device.browser_search" |
    "device.open_notification_shade";
  input: Record<string, unknown>;
};

/** A bounded visible app label, never a package ID, URI, or command. */
export function isLaunchableAppLabel(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const normalized=value.toLowerCase();
  return value.length >= 2 && value.length <= 56 &&
    value.trim() === value && /^[a-z0-9][a-z0-9 ._+-]*$/.test(normalized) &&
    !/\s{2}|\b(?:and|then|send|text|message|call|dial|delete|install|uninstall)\b/.test(normalized) &&
    !new Set(["app","an app","the app"]).has(normalized);
}

export function parseNativeOwnerIntent(request: string): NativeOwnerIntent | null {
  const chromeQuery=parseChromeSearchIntent(request);
  if(chromeQuery) return {toolId:"device.browser_search",input:{query:chromeQuery}};
  const text = normalizeNativeRequest(request);
  if (text === null) return null;
  if (/^(?:inspect|check|show|scan) (?:the )?(?:five|5) (?:home )?apps(?: on (?:my )?home screen)?$/.test(text))
    return {toolId:"device.inspect_home_apps",input:{}};
  if (new Set([
    "open notification bar", "open the notification bar", "open notifications",
    "open the notifications", "show notifications", "show my notifications",
    "open notification shade", "open the notification shade",
    "pull down notifications", "show notification bar"
  ]).has(text))
    return {toolId:"device.open_notification_shade",input:{}};
  const desired = parseFlashlightIntent(text);
  if (desired !== null) return {toolId:"device.set_flashlight",input:{enabled:desired}};
  if (/^(?:check|show|what is|what's) (?:my |the )?(?:agent |device )?status$/.test(text))
    return {toolId:"device.status",input:{}};
  if (new Set([
    "battery", "battery status", "battery level", "battery percentage",
    "check battery", "check my battery", "what is my battery",
    "what is my battery percentage", "how much battery do i have",
    "how much battery is left", "what's my battery percentage"
  ]).has(text))
    return {toolId:"device.battery_status",input:{}};
  if (/^(?:(?:check|show|what is|what's) (?:my |the )?(?:device |phone )?(?:battery|charge)(?: level| status| percentage| percent)?|(?:what is|what's) (?:my |the )?(?:device |phone )?(?:battery|charge) percentage|how much (?:battery|charge) (?:do i have|is left)|how (?:much|many) percent (?:battery|charge) (?:do i have|is left))$/.test(text))
    return {toolId:"device.battery_status",input:{}};
  if (new Set([
    "storage", "phone storage", "storage status", "device storage",
    "check storage", "check my storage", "how much storage do i have",
    "how much storage is free", "how much storage is left",
    "what is my storage", "what is my phone storage"
  ]).has(text))
    return {toolId:"device.storage_status",input:{}};
  if (/^(?:open|launch|start|turn on) (?:my |the )?camera(?: app)?$/.test(text))
    return {toolId:"device.open_camera",input:{}};
  const app = text.match(/^(?:open|launch|start) (?:my |the )?(whatsapp business|whatsapp)(?: app)?$/);
  if (app) return {toolId:"device.open_app",input:{app:app[1]==="whatsapp business"?"whatsapp-business":"whatsapp"}};
  const namedApp = text.match(/^(?:open|launch|start) (?:my |the )?([a-z0-9][a-z0-9 ._+-]{1,55})(?: app)?$/);
  if (namedApp) {
    const label=namedApp[1].replace(/ app$/,"").trim();
    if (isLaunchableAppLabel(label)) return {toolId:"device.open_app",input:{app:label}};
  }
  return null;
}

export type NativeOwnerFactPlanStep = {
  toolId: "device.battery_status" | "device.storage_status";
  input: Record<string, unknown>;
};

/**
 * Recognize one or two explicit read-only battery/storage facts as a scope
 * boundary. This returns no execution order: the model chooses each next tool.
 */
export function parseNativeOwnerFactPlan(request: string): NativeOwnerFactPlanStep[] | null {
  if (typeof request !== "string" || request.length < 3 || request.length > 420 ||
      /[\x00-\x1f]/.test(request)) return null;
  const parts = request.trim().split(/\s+(?:and then|then|and)\s+/i);
  if (parts.length < 1 || parts.length > 2 || parts.some(part => part.length < 3)) return null;
  const plan: NativeOwnerFactPlanStep[] = [];
  for (const part of parts) {
    const intent = parseNativeOwnerIntent(part);
    if (!intent || (intent.toolId !== "device.battery_status" &&
        intent.toolId !== "device.storage_status")) return null;
    if (plan.some(step => step.toolId === intent.toolId)) return null;
    plan.push({toolId: intent.toolId, input: {}});
  }
  return plan;
}

/** Authorize one model-proposed step in an owner-scoped fact plan. */
export function requestAllowsNativeOwnerFactPlanTool(
  request: string,
  toolId: string,
  input: Record<string, unknown>,
  observedToolIds: readonly string[] = []
): boolean {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).length !== 0) return false;
  const plan = parseNativeOwnerFactPlan(request);
  if (!plan) return false;
  const observed = new Set(observedToolIds);
  return plan.some(step => step.toolId === toolId && !observed.has(toolId));
}

export function requestAllowsNativeTool(
  request: string, toolId: string, input: Record<string, unknown>
): boolean {
  const intent = parseNativeOwnerIntent(request);
  if (!intent || intent.toolId !== toolId || !input || typeof input !== "object" || Array.isArray(input))
    return false;
  const expected = intent.input;
  return Object.keys(input).length === Object.keys(expected).length &&
    Object.entries(expected).every(([k,v])=>Object.prototype.hasOwnProperty.call(input,k) && input[k]===v);
}
