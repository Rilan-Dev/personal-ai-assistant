import type {Tool,Planner} from './runtime.ts';
import type {ToolInput} from '../../agent-contracts/src/index.ts';
import type {ScreenIconSnapshot} from '../../agent-contracts/src/screen-icons.ts';
import {inspectGuidedScreenPlan} from './screen-confidence.ts';
import type {createOwnerScreenGrant} from './screen-grounding.ts';

type Grant=ReturnType<typeof createOwnerScreenGrant>;
type LocalAnswer={status:string;answer:string;elementIds:string[]};
type Resolver=(snapshot:ScreenIconSnapshot,question:string,now:number)=>LocalAnswer;
const exact=(input:unknown,key:string):input is ToolInput=>
 !!input&&typeof input==='object'&&!Array.isArray(input)&&
 Object.keys(input).length===1&&
 typeof (input as Record<string,unknown>)[key]==='string'&&
 (input as Record<string,string>)[key].length<=100;
const permittedQuestion=(question:string):boolean=>
 /^(?:where is|where's|find|locate|show me) (?:the |my )?(?:search|menu|more options|back|settings|close|call|send|delete|camera|share|attach|microphone|video call)(?: icon| button| control)?\??$/i.test(question.trim())||
 /^(?:what icons are on (?:my |the )?screen|list (?:visible )?icons)\??$/i.test(question.trim());
const navigationTemplates=new Set([
 'find search in menu','open search from menu','open settings from menu',
 'find settings in menu','open menu','find search'
]);
type ReadOnlyScreenRequest={toolId:'screen.observe'|'screen.suggest_navigation';input:ToolInput};
function readOnlyScreenRequest(request:string):ReadOnlyScreenRequest|null{
 const normalized=request.trim().toLowerCase().replace(/[?.!]+$/,'');
 if(navigationTemplates.has(normalized))
  return {toolId:'screen.suggest_navigation',input:{request:normalized}};
 if(permittedQuestion(request))
  return {toolId:'screen.observe',input:{question:request}};
 return null;
}
export function exactReadOnlyScreenTool(request:string,toolId:string,
 input:Record<string,unknown>):ReadOnlyScreenRequest|null{
 const expected=readOnlyScreenRequest(request);
 if(!expected||expected.toolId!==toolId||Object.keys(input).length!==Object.keys(expected.input).length)
  return null;
 return Object.entries(expected.input).every(([key,value])=>
  Object.prototype.hasOwnProperty.call(input,key)&&input[key]===value)?expected:null;
}
/**
 * Register only in an owner-visible app. Calls are blocked until an explicit,
 * in-memory metadata release exists; there is no general screen permission
 * bypass, screenshot transfer, native click, approval token or tap coordinate.
 */
export function createReadOnlyScreenTools(
 grant:Grant,resolve:Resolver,clock:()=>number=Date.now
):Tool[]{
 const observe:Tool={
  id:'screen.observe',description:'Read a short-lived, owner-released icon snapshot; no Android action.',
  inputSchema:{type:'object',properties:{question:{type:'string',minLength:3,maxLength:100}},required:['question'],additionalProperties:false},
  capabilities:[],risk:'low',hasExternalSideEffect:false,
  validateInput:(input:unknown):input is ToolInput=>
   exact(input,'question')&&permittedQuestion(input.question as string),
  execute:async(input)=>{
   if(!observe.validateInput(input))return {status:'blocked',reason:'Unsupported read-only screen question'};
   const now=clock(),snap=grant.read(now);
   if(!snap)return {status:'blocked',reason:'Owner screen release missing or expired'};
   const response=resolve(snap,input.question as string,now);
   return {status:'success',data:{answer:response.answer,status:response.status,snapshotId:snap.snapshotId,actionEligible:false}};
  }
 };
 const suggest:Tool={
  id:'screen.suggest_navigation',description:'Suggest an owner-confirmed non-executable menu path.',
  inputSchema:{type:'object',properties:{request:{type:'string',minLength:3,maxLength:100}},required:['request'],additionalProperties:false},
  capabilities:[],risk:'low',hasExternalSideEffect:false,
  validateInput:(input:unknown):input is ToolInput=>
   exact(input,'request')&&navigationTemplates.has((input.request as string).toLowerCase().trim()),
  execute:async(input)=>{
   if(!suggest.validateInput(input))return {status:'blocked',reason:'Unsupported navigation suggestion'};
   const now=clock(),snap=grant.read(now);
   if(!snap)return {status:'blocked',reason:'Owner screen release missing or expired'};
   const proposal=inspectGuidedScreenPlan(input.request as string,snap,now);
   return {status:'success',data:{...proposal,snapshotId:snap.snapshotId,actionEligible:false,answer:proposal.message}};
  }
 };
 return [observe,suggest];
}
/** Screen assistance requires the configured model to select an exact registered read. */
export function createScreenAwarePlanner(
 base:Planner,grant:Grant,resolve:Resolver,clock:()=>number=Date.now,
 modelSelectsTools=false
):Planner{
 return {next:async(request,observations,signal)=>{
  const scope=readOnlyScreenRequest(request);
  if(!scope)return base.next(request,observations,signal);
  if(signal?.aborted)return {type:'clarify',question:'Screen assistance was cancelled.'};
  if(!grant.read(clock()))return {type:'clarify',
   question:'Open Nexa Tools, scan icons and explicitly release the short-lived icon metadata to the assistant.'};
  if(!observations.length){
   if(modelSelectsTools){
    const decision=await base.next(request,observations,signal);
    if(signal?.aborted)return {type:'clarify',question:'Screen assistance was cancelled.'};
    if(decision.type==='clarify')return decision;
    if(decision.type!=='tool'||!exactReadOnlyScreenTool(request,
      decision.call.toolId,decision.call.input))
     return {type:'clarify',question:'The model did not select the exact owner-released screen read. No screen data was returned.'};
    return decision;
   }
   return {type:'clarify',question:'Connect a configured model so it can select the exact owner-released screen read. No screen data was returned.'};
  }
  if(observations.length){
   const last=observations[observations.length-1];
   if(!['screen.observe','screen.suggest_navigation'].includes(last.call.toolId))
    return base.next(request,observations,signal);
   // Explicit owner release is rechecked BEFORE returning an observation.
   // Do not replay another question's result into this request or continue
   // after revocation/backgrounding/expiry.
   const current=grant.read(clock());
   const data=last.outcome.status==='success'?last.outcome.data:null;
   if(observations.length!==1 || !current ||
      !exactReadOnlyScreenTool(request,last.call.toolId,last.call.input) ||
      !data || typeof data!=='object' || !('snapshotId' in data) ||
      data.snapshotId!==current.snapshotId)
    return {type:'clarify',question:'Screen consent expired or observation context changed. Scan and release the current screen again.'};
   const message=data&&typeof data==='object'&&'answer' in data&&typeof data.answer==='string'
    ?data.answer:'Screen observation was unavailable. No action was taken.';
   return {type:'done',response:message};
  }
  return {type:'clarify',question:'Screen observation was not available. No action was taken.'};
 }};
}
