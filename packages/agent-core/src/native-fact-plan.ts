import {
  parseNativeOwnerFactPlan,
  requestAllowsNativeOwnerFactPlanTool
} from "../../agent-contracts/src/intent-policy.ts";
import type {ToolCall, ToolOutcome} from "../../agent-contracts/src/index.ts";
import type {Planner} from "./runtime.ts";

type Observation={call:ToolCall;outcome:ToolOutcome};

function record(value:unknown):Record<string,unknown>|null {
  return value&&typeof value==="object"&&!Array.isArray(value)
    ?value as Record<string,unknown>:null;
}

function emptyInput(value:unknown):boolean {
  const parsed=record(value);
  return Boolean(parsed&&Object.keys(parsed).length===0);
}

function formatGb(value:number):string {
  const rounded=Math.round(value*10)/10;
  return Number.isInteger(rounded)?String(rounded):rounded.toFixed(1);
}

function formatFact(toolId:string,outcome:ToolOutcome):string|null {
  if(outcome.status!=="success")return null;
  const data=record(outcome.data);
  if(!data)return null;
  if(toolId==="device.battery_status"){
    const level=data.levelPercent;
    if(!Number.isInteger(level)||Number(level)<0||Number(level)>100||
        typeof data.charging!=="boolean")return null;
    return `Android reports battery at ${Number(level)}%; ${data.charging?"charging":"not currently charging"}.`;
  }
  if(toolId==="device.storage_status"){
    const total=data.totalGb,free=data.freeGb,used=data.usedGb;
    if(typeof total!=="number"||!Number.isFinite(total)||total<=0||total>1_000_000||
        typeof free!=="number"||!Number.isFinite(free)||free<0||free>total||
        typeof used!=="number"||!Number.isFinite(used)||used<0||used>total)return null;
    return `Android reports ${formatGb(used)} GB used of ${formatGb(total)} GB total, with ${formatGb(free)} GB free.`;
  }
  return null;
}

function completedResponse(plan:ReturnType<typeof parseNativeOwnerFactPlan>,
  observations:readonly Observation[]):string|null {
  if(!plan)return null;
  const parts:string[]=[];
  for(const step of plan){
    const observation=observations.find(item=>item.call.toolId===step.toolId);
    if(!observation||!emptyInput(observation.call.input))return null;
    const summary=formatFact(step.toolId,observation.outcome);
    if(!summary)return null;
    parts.push(summary);
  }
  return parts.join(" ");
}

/**
 * Constrain exact owner battery/storage requests to the requested registered
 * reads while leaving call order to the selected model. Results are rendered
 * locally only after every requested read has verified successfully.
 */
export function createNativeFactPlanPlanner(base:Planner):Planner {
  return {async next(request,observations,signal){
    const plan=parseNativeOwnerFactPlan(request);
    if(!plan)return base.next(request,observations,signal);
    if(signal?.aborted)return {type:"clarify",question:"Device reading was cancelled."};

    const seen=new Set<string>();
    for(const observation of observations){
      if(!plan.some(step=>step.toolId===observation.call.toolId)||
          seen.has(observation.call.toolId)||!emptyInput(observation.call.input)||
          observation.outcome.status!=="success")
        return {type:"clarify",question:"The requested device readings are incomplete or unexpected. No further action was taken."};
      seen.add(observation.call.toolId);
    }

    if(seen.size===plan.length){
      const response=completedResponse(plan,observations);
      return response
        ?{type:"done",response}
        :{type:"clarify",question:"Android did not return complete verified readings. No further action was taken."};
    }

    const decision=await base.next(request,observations,signal);
    if(signal?.aborted)return {type:"clarify",question:"Device reading was cancelled."};
    if(decision.type==="tool"&&
        !requestAllowsNativeOwnerFactPlanTool(request,decision.call.toolId,
          decision.call.input,[...seen]))
      return {type:"clarify",question:"The model proposed a device tool outside the requested read-only plan. Nothing else was executed."};
    if(decision.type==="done")
      return {type:"clarify",question:"The requested device readings were not all verified. No further action was taken."};
    return decision;
  }};
}
