import { parseNativeOwnerFactPlan, parseNativeOwnerIntent, requestAllowsNativeTool } from "../../agent-contracts/src/intent-policy.ts";
import type { ToolCall, ToolOutcome } from "../../agent-contracts/src/index.ts";
import { androidToolOutcomeFormatter } from "./android-tool-outcome-formatter.ts";
import type { Planner } from "./runtime.ts";

type Observation = { call: ToolCall; outcome: ToolOutcome };

/**
 * Treat a recognized one-step Android intent as an authorization boundary,
 * then require the configured model to select that exact registered tool.
 * This parser never creates the live tool call itself.
 */
export function createNativeOwnerIntentPlanner(base: Planner): Planner {
  return {
    async next(request, observations, signal) {
      const intent = parseNativeOwnerIntent(request);
      // Home inspection has its own bounded report and evidence contract.
      if (!intent || intent.toolId === "device.inspect_home_apps")
        return base.next(request, observations, signal);

      if (signal?.aborted)
        return { type: "clarify", question: "Android action was cancelled." };

      if (observations.length === 0) {
        const decision = await base.next(request, observations, signal);
        if (signal?.aborted)
          return { type: "clarify", question: "Android action was cancelled." };
        if (decision.type === "clarify") return decision;
        if (decision.type !== "tool" || !requestAllowsNativeTool(
          request, decision.call.toolId, decision.call.input
        ))
          return {
            type: "clarify",
            question: "The model did not select the exact Android action requested. Nothing was executed."
          };
        return decision;
      }

      const previous = observations[0];
      if (observations.length !== 1 ||
          previous.call.toolId !== intent.toolId ||
          !requestAllowsNativeTool(request, previous.call.toolId, previous.call.input) ||
          previous.outcome.status !== "success")
        return {
          type: "clarify",
          question: "Android did not verify the requested action. No further actions were taken."
        };

      // Fact reads already have a stricter local result formatter. Other
      // single actions use the bounded Android outcome formatter so a remote
      // planner cannot invent a success claim or ask for another action.
      const finalizer = parseNativeOwnerFactPlan(request)
        ? base
        : androidToolOutcomeFormatter;
      const decision = await finalizer.next(request, observations, signal);
      if (signal?.aborted)
        return { type: "clarify", question: "Android action was cancelled." };
      if (decision.type === "tool")
        return {
          type: "clarify",
          question: "The request authorized one Android action only. No additional action was taken."
        };
      return decision;
    }
  };
}
