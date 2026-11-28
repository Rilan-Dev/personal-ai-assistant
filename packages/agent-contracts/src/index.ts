/** Cross-platform public tool interface. Never give the model unrestricted native method access. */
export type Capability =
  | "apps.launch" | "device.observe" | "device.interact"
  | "contacts.read" | "location.read" | "notifications.read"
  | "messaging.compose" | "messaging.send" | "calls.place"
  | "hardware.flashlight";

export type RiskLevel = "low" | "medium" | "high";
export type ToolInput = Record<string, unknown>;
/** JSON Schema exposed to a model as a proposal shape; host validation remains authoritative. */
export type ToolInputSchema = {
  type: "object";
  properties: Readonly<Record<string, unknown>>;
  required?: readonly string[];
  additionalProperties?: boolean;
};
export type ToolCall = { callId: string; toolId: string; input: ToolInput };
export type ToolMetadata = {
  id: string;
  description: string;
  capabilities: readonly Capability[];
  risk: RiskLevel;
  hasExternalSideEffect: boolean;
  /** Optional model-visible input schema. This never replaces validateInput. */
  inputSchema?: ToolInputSchema;
};
export type ToolOutcome =
  | { status: "success"; data: unknown }
  | { status: "blocked"; reason: string }
  | { status: "error"; message: string };

export type PlannerDecision =
  | { type: "tool"; call: ToolCall }
  | { type: "done"; response: string }
  | { type: "clarify"; question: string };
export type AgentTraceEvent =
  | { type: "planning"; iteration: number; atMs?: number }
  | { type: "executing"; call: ToolCall; atMs?: number }
  | { type: "tool_result"; callId: string; outcome: ToolOutcome; atMs?: number }
  | { type: "approval_required"; call: ToolCall }
  | { type: "completed"; message: string }
  | { type: "stopped"; reason: string };
export { requestAllowsNativeTool, requestAllowsNativeOwnerFactPlanTool,
  parseNativeOwnerIntent,
  parseNativeOwnerFactPlan, isLaunchableAppLabel } from "./intent-policy.ts";
export type { NativeOwnerFactPlanStep, NativeOwnerIntent } from "./intent-policy.ts";

export {iconSemanticFromLabel, parseScreenIconSnapshot} from './screen-icons.ts';
export type {ScreenIconSnapshot, ScreenIcon, IconSemantic, IconRect, IconEvidence} from './screen-icons.ts';
// Experimental DSH-style planning contract: deliberately not executable.
export { bindTaskPlan, TaskPlanRejected, NEXA_TASK_PLAN_VERSION,
  NEXA_TASK_V2_ENABLED, NEXA_TASK_PLAN_MAX_STEPS } from "./task-plan.ts";
export type { TaskOrigin, TaskEvidenceKind, TrustedTaskTool, TaskStepProposal,
  TaskPlanProposal, TaskPlanAdmission, BoundTaskStep, BoundTaskPlan,
  TaskPlanRejectCode } from "./task-plan.ts";
