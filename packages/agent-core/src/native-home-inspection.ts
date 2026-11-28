import { requestAllowsNativeTool } from "../../agent-contracts/src/intent-policy.ts";
import type { ToolCall, ToolOutcome } from "../../agent-contracts/src/index.ts";
import type { Planner } from "./runtime.ts";

type Observation={call:ToolCall;outcome:ToolOutcome};

function emptyInput(value:unknown):boolean {
  return value!==null&&typeof value==="object"&&!Array.isArray(value)&&
    Object.keys(value).length===0;
}

function safeReport(outcome:ToolOutcome):string|null {
  if(outcome.status!=="success"||!outcome.data||typeof outcome.data!=="object"||
      Array.isArray(outcome.data))return null;
  const data=outcome.data as Record<string,unknown>;
  const report=data.report;
  if(data.evidence!=="android_launcher_aggregate"||data.actionPerformed!==false||
      typeof report!=="string"||report.length>950||
      !/^HOME_PILOT(?:_READ_ONLY)?: [A-Za-z0-9 .,;:/()=-]+$/.test(report))return null;
  return report;
}

/**
 * Let the configured model select the registered home observation tool, while
 * constraining this exact request to one empty-input read and rendering only
 * its bounded native aggregate locally.
 */
export function createNativeHomeInspectionPlanner(base:Planner):Planner {
  return {async next(request,observations,signal){
    const authorized=requestAllowsNativeTool(request,"device.inspect_home_apps",{});
    if(!authorized)return base.next(request,observations,signal);
    if(signal?.aborted)
      return {type:"clarify",question:"Home screen inspection was cancelled."};
    if(observations.length===0){
      const decision=await base.next(request,observations,signal);
      if(signal?.aborted)
        return {type:"clarify",question:"Home screen inspection was cancelled."};
      if(decision.type==="clarify")return decision;
      if(decision.type!=="tool"||decision.call.toolId!=="device.inspect_home_apps"||
          !emptyInput(decision.call.input))
        return {type:"clarify",question:"The model did not select the requested bounded home screen read. Nothing was inspected."};
      return decision;
    }
    if(observations.length!==1||
        observations[0].call.toolId!=="device.inspect_home_apps"||
        !emptyInput(observations[0].call.input))
      return {type:"clarify",question:"The home screen inspection returned an unexpected tool history. No further action was taken."};
    const report=safeReport(observations[0].outcome);
    return report
      ?{type:"done",response:report}
      :{type:"clarify",question:"Android did not return a complete bounded launcher report. No further action was taken."};
  }};
}
