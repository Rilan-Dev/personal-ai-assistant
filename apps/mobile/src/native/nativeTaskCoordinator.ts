import {NativeModules,Platform} from 'react-native';

type TaskNativeBridge={
  recentNativeTaskTimeline(limit:number):Promise<string>;
  recentUnifiedTaskTimeline(limit:number):Promise<string>;
  redactTerminalLegacyVoiceTask?(taskId:string):Promise<boolean>;
  revokeNativeTask(taskId:string):Promise<boolean>;
};
export const nativeTaskCoordinatorAvailable=()=>Platform.OS==='android' &&
  typeof NativeModules.PAAConversationHistory?.recentNativeTaskTimeline==='function';


/** Only non-sensitive, owner-visible task metadata leaves the native coordinator. */
export type NativeTaskSummary={
  taskId:string;
  stepId:string;
  ordinal:number;
  origin:'chat'|'live-voice'|'assistant-role'|'overlay';
  status:'ready'|'running'|'completed'|'cancelled'|'uncertain';
  revision:number;
  updatedAt:number;
  operation:'get_battery_level'|'get_storage_usage'|'get_visible_controls';
  stepStatus:'pending'|'outcome_unknown'|'verified'|'cancelled'|'uncertain';
  observation:'none'|'verified';
};
const nativeId=/^task-[0-9a-f-]{36}$/;
const nativeStepId=/^step-[0-9a-f-]{36}$/;
const validSummary=(input:unknown):input is NativeTaskSummary=>{
  if(!input||typeof input!=='object'||Array.isArray(input))return false;
  const x=input as Record<string,unknown>;
  return typeof x.taskId==='string'&&nativeId.test(x.taskId)&&
    typeof x.stepId==='string'&&nativeStepId.test(x.stepId)&&
    Number.isSafeInteger(x.ordinal)&&Number(x.ordinal)>=0&&Number(x.ordinal)<4&&
    ['chat','live-voice','assistant-role','overlay'].includes(String(x.origin))&&
    ['ready','running','completed','cancelled','uncertain'].includes(String(x.status))&&
    Number.isSafeInteger(x.revision)&&Number(x.revision)>0&&
    Number.isSafeInteger(x.updatedAt)&&Number(x.updatedAt)>0&&
    ['get_battery_level','get_storage_usage','get_visible_controls'].includes(String(x.operation))&&
    ['pending','outcome_unknown','verified','cancelled','uncertain'].includes(String(x.stepStatus))&&
    ['none','verified'].includes(String(x.observation));
};
export async function listNativeTaskTimeline():Promise<NativeTaskSummary[]>{
  if(!nativeTaskCoordinatorAvailable()||
      typeof NativeModules.PAAConversationHistory?.recentNativeTaskTimeline!=='function')
    return [];
  const response=await (NativeModules.PAAConversationHistory as TaskNativeBridge).recentNativeTaskTimeline(25);
  if(typeof response!=='string'||response.length>40000)
    throw Error('Invalid native task history');
  const rows:unknown=JSON.parse(response);
  if(!Array.isArray(rows)||rows.length>25||rows.some(x=>!validSummary(x)))
    throw Error('Native task history did not match its schema');
  return rows;
}
export async function revokeNativeTask(taskId:string):Promise<boolean>{
  if(!nativeId.test(taskId)||!nativeTaskCoordinatorAvailable()||
    typeof NativeModules.PAAConversationHistory?.revokeNativeTask!=='function')
    throw Error('Native task revocation unavailable');
  return (await (NativeModules.PAAConversationHistory as TaskNativeBridge).revokeNativeTask(taskId))===true;
}


/** Redact private text from a terminal Voice cursor in BOTH encrypted stores,
 * while retaining the permanent no-replay evidence and anonymous status.
 * Never changes a running task or authorizes an Android tool.
 */
export async function redactTerminalLegacyVoiceTask(taskId:string):Promise<boolean>{
  if(!nativeId.test(taskId))throw Error('Invalid Voice task identity');
  const api=NativeModules.PAAConversationHistory as TaskNativeBridge|undefined;
  if(Platform.OS!=='android'||typeof api?.redactTerminalLegacyVoiceTask!=='function')
    throw Error('Native Voice privacy controls are unavailable');
  return (await api.redactTerminalLegacyVoiceTask(taskId))===true;
}

/** Canonical plus legacy task metadata. Legacy Voice entries are NOT evidence
 * of delivery, approval, or a task with resumable native execution authority.
 */
export type UnifiedTaskSummary={
  taskId:string;
  source:'native'|'ui_action_audit'|'chat_action_audit'|'legacy_voice_checkpoint';
  origin:'chat'|'live-voice'|'assistant-role'|'overlay';
  status:string;
  revision:number;
  updatedAt:number;
  stepCount:number;
  verifiedSteps:number;
  detailsRedacted?:boolean;
  /** Opaque attribution only; an observed UI dispatch is not a verified parent step. */
  parentTaskId?:string;
  parentOrdinal?:number;
  /** Claimed UI effects and narrower observed screen changes, not goal success. */
  linkedUiActions?:number;
  observedUiActions?:number;
};
export async function listUnifiedTaskTimeline():Promise<UnifiedTaskSummary[]>{
  const native=NativeModules.PAAConversationHistory as TaskNativeBridge|undefined;
  if(Platform.OS!=='android'||typeof native?.recentUnifiedTaskTimeline!=='function')
    return [];
  const raw=await native.recentUnifiedTaskTimeline(40);
  if(typeof raw!=='string'||raw.length>50_000)
    throw Error('Task summary response is too large');
  const parsed:unknown=JSON.parse(raw);
  if(!Array.isArray(parsed)||parsed.length>40)throw Error('Invalid task index');
  const valid=(x:unknown):x is UnifiedTaskSummary=>{
    if(!x||typeof x!=='object'||Array.isArray(x))return false;
    const t=x as Record<string,unknown>;
    return typeof t.taskId==='string'&&/^task-[A-Za-z0-9_-]{8,96}$/.test(t.taskId)&&
      (t.source==='native'||t.source==='ui_action_audit'||t.source==='chat_action_audit'||t.source==='legacy_voice_checkpoint')&&
      ['chat','live-voice','assistant-role','overlay'].includes(String(t.origin))&&
      typeof t.status==='string'&&/^[a-z_]{1,40}$/.test(t.status)&&
      Number.isSafeInteger(t.revision)&&Number(t.revision)>=0&&
      Number.isSafeInteger(t.updatedAt)&&Number(t.updatedAt)>0&&
      Number.isSafeInteger(t.stepCount)&&Number(t.stepCount)>=0&&
      Number(t.stepCount)<=8&&Number.isSafeInteger(t.verifiedSteps)&&
      Number(t.verifiedSteps)>=0&&Number(t.verifiedSteps)<=Number(t.stepCount)&&
      (t.detailsRedacted===undefined||typeof t.detailsRedacted==='boolean')&&
      (t.parentTaskId===undefined||
        (t.source==='ui_action_audit' &&
          typeof t.parentTaskId==='string' &&
          /^task-[A-Za-z0-9_-]{8,96}$/.test(t.parentTaskId) &&
          t.parentTaskId!==t.taskId))&&
      (t.parentOrdinal===undefined||
        (t.parentTaskId!==undefined&&Number.isSafeInteger(t.parentOrdinal)&&
          Number(t.parentOrdinal)>=0&&Number(t.parentOrdinal)<8))&&
      (t.linkedUiActions===undefined ||
        (t.source==='legacy_voice_checkpoint' &&
          Number.isSafeInteger(t.linkedUiActions) &&
          Number(t.linkedUiActions)>=1&&Number(t.linkedUiActions)<=8))&&
      (t.observedUiActions===undefined ||
        (t.linkedUiActions!==undefined &&
          Number.isSafeInteger(t.observedUiActions)&&
          Number(t.observedUiActions)>=0 &&
          Number(t.observedUiActions)<=Number(t.linkedUiActions)));
  };
  if(parsed.some(x=>!valid(x)))throw Error('Unrecognized task index entry');
  return parsed;
}
