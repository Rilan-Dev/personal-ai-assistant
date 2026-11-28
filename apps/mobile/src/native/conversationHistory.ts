import {NativeModules,Platform} from 'react-native';
import type {LocalConversationSummary} from '@paa/agent-core';

export type NexaConversationEntry={
  id:number; sessionId:string; channel:'voice'|'chat'|'tool';
  provider:string; role:'user'|'assistant'|'tool'; text:string; createdAt:number;
};
export type NexaProcessExit={
  process:string;timestamp:number;reason:string;reasonCode:number;
  pid:number;importance:number;rssKb:number;
};
export type NexaTaskHistoryEntry={
  taskId:string;sessionId:string;status:string;stepIndex:number;
  goal:string;steps:string[];lastEvidence:string;updatedAt:number;
};
export type LocalChatContextBundle={
  recent:Array<{id:string;role:'user'|'assistant';text:string}>;
  summary:LocalConversationSummary|null;
  summaryVersion:number;
  summaryStatus:'none'|'active'|'stale';
  summaryThroughId:string;
  summaryFirstId:string;
  summarySourceCount:number;
  summaryDigest:string;
  sourceMessages:Array<{id:string;role:'user'|'assistant';text:string}>;
  scanThroughId:string;
  hasMoreSources:boolean;
};
type Bridge={
  appendEntry(session:string,channel:string,provider:string,role:string,text:string):Promise<boolean>;
  recentEntries(limit:number):Promise<string>;
  recentChatContext?(session:string,provider:string,excludeLatestRequest:string,limit:number):Promise<string>;
  hasEarlierChatContext?(session:string,provider:string,excludeLatestRequest:string):Promise<boolean>;
  searchEarlierChatContext?(session:string,provider:string,currentRequest:string,
    query:string,limit:number):Promise<string>;
  conversationContextBundle?(session:string,provider:string,
    excludeLatestRequest:string):Promise<string>;
  saveConversationContextSummary?(session:string,provider:string,expectedVersion:number,
    expectedStatus:'none'|'active'|'stale',expectedThroughId:string,scanThroughId:string,
    summaryJson:string):Promise<boolean>;
  getActiveChatSession?():Promise<string>;
  beginNewChatSession?():Promise<string>;
  recentTasks(limit:number):Promise<string>;
  recentAndroidProcessExits():Promise<string>;
  shareAndroidProcessExits():Promise<boolean>;
  copyAllHistory():Promise<boolean>;
  shareAllHistory():Promise<boolean>;
};
const bridge=():Bridge=>{
  if(Platform.OS!=='android'||!NativeModules.PAAConversationHistory)
    throw new Error('Android local history unavailable');
  return NativeModules.PAAConversationHistory as Bridge;
};
export const historyAvailable=()=>Platform.OS==='android' &&
  typeof NativeModules.PAAConversationHistory?.recentEntries==='function';
export const appendConversation=(session:string,channel:'chat'|'voice'|'tool',
  provider:string,role:'user'|'assistant'|'tool',text:string):Promise<boolean>=>
    bridge().appendEntry(session,channel,provider,role,text);
export async function recentConversations(limit=100):Promise<NexaConversationEntry[]>{
  const raw=await bridge().recentEntries(limit);
  return JSON.parse(raw) as NexaConversationEntry[];
}
export async function recentLocalChatContext(session:string,
  excludeLatestRequest='',provider=''):Promise<Array<{role:'user'|'assistant';text:string}>>{
  if(!historyAvailable())return [];
  const api=bridge();
  if(typeof api.recentChatContext!=='function')return [];
  try{
    const raw=await api.recentChatContext(session,provider,excludeLatestRequest,32);
    const value=JSON.parse(raw) as unknown;
    if(!Array.isArray(value))return [];
    return value.filter((entry):entry is {role:'user'|'assistant';text:string}=>
      !!entry&&typeof entry==='object'&&
      ((entry as {role?:unknown}).role==='user'||(entry as {role?:unknown}).role==='assistant')&&
      typeof (entry as {text?:unknown}).text==='string'&&
      (entry as {text:string}).text.length>0&&
      (entry as {text:string}).text.length<=900);
  }catch{return [];}
}
export async function localChatContextBundle(session:string,provider:string,
  excludeLatestRequest=''):Promise<LocalChatContextBundle|null>{
  if(!historyAvailable()||!session||!provider||excludeLatestRequest.length>2000)return null;
  const api=bridge();
  if(typeof api.conversationContextBundle!=='function')return null;
  try{
    const raw=await api.conversationContextBundle(session,provider,excludeLatestRequest);
    const value=JSON.parse(raw) as Record<string,unknown>;
    const readRows=(input:unknown,max:number,maxText:number)=>Array.isArray(input)
      ?input.slice(0,max).flatMap(item=>{
        if(!item||typeof item!=='object')return [];
        const row=item as Record<string,unknown>;
        if(typeof row.id!=='string'||!/^\d{1,18}$/.test(row.id)||
          (row.role!=='user'&&row.role!=='assistant')||typeof row.text!=='string'||
          !row.text.trim()||row.text.length>maxText)return [];
        return [{id:row.id,role:row.role,text:row.text}] as Array<{
          id:string;role:'user'|'assistant';text:string}>;
      }):[];
    const summaryValue=value.summary===null?null:value.summary;
    let summary:LocalConversationSummary|null=null;
    if(typeof summaryValue==='string'){
      try{summary=JSON.parse(summaryValue) as LocalConversationSummary;}catch{return null;}
    }
    if(summaryValue!==null&&typeof summaryValue!=='string')return null;
    if(!Number.isInteger(value.summaryVersion)||typeof value.summaryStatus!=='string'||
      !['none','active','stale'].includes(value.summaryStatus)||
      typeof value.summaryThroughId!=='string'||!/^\d{1,18}$/.test(value.summaryThroughId)||
      typeof value.summaryFirstId!=='string'||!/^\d{1,18}$/.test(value.summaryFirstId)||
      !Number.isInteger(value.summarySourceCount)||typeof value.summaryDigest!=='string'||
      typeof value.scanThroughId!=='string'||!/^\d{1,18}$/.test(value.scanThroughId)||
      typeof value.hasMoreSources!=='boolean')return null;
    return {recent:readRows(value.recent,8,900),summary,
      summaryVersion:Number(value.summaryVersion),
      summaryStatus:value.summaryStatus as LocalChatContextBundle['summaryStatus'],
      summaryThroughId:value.summaryThroughId,summaryFirstId:value.summaryFirstId,
      summarySourceCount:Number(value.summarySourceCount),summaryDigest:value.summaryDigest,
      sourceMessages:readRows(value.sourceMessages,16,1600),scanThroughId:value.scanThroughId,
      hasMoreSources:value.hasMoreSources};
  }catch{return null;}
}
export async function saveLocalChatContextSummary(session:string,provider:string,
  bundle:LocalChatContextBundle,summary:LocalConversationSummary):Promise<boolean>{
  if(!historyAvailable()||!session||!provider)return false;
  const api=bridge();
  if(typeof api.saveConversationContextSummary!=='function')return false;
  try{return await api.saveConversationContextSummary(session,provider,bundle.summaryVersion,
    bundle.summaryStatus,bundle.summaryThroughId,bundle.scanThroughId,
    JSON.stringify(summary))===true;}catch{return false;}
}
export async function localChatHistorySearchAvailable(session:string,provider:string,
  excludeLatestRequest=''):Promise<boolean>{
  if(!historyAvailable())return false;
  const api=bridge();
  if(typeof api.hasEarlierChatContext!=='function')return false;
  try{return await api.hasEarlierChatContext(session,provider,excludeLatestRequest)===true;}
  catch{return false;}
}
export type LocalChatHistoryMatch={role:'user'|'assistant';text:string};
export async function searchEarlierLocalChatContext(session:string,provider:string,
  currentRequest:string,query:string,limit=5):Promise<LocalChatHistoryMatch[]>{
  if(!historyAvailable()||!session||!provider||!currentRequest||!query.trim())return [];
  const api=bridge();
  if(typeof api.searchEarlierChatContext!=='function')
    throw new Error('Local chat history search is unavailable');
  try{
    const raw=await api.searchEarlierChatContext(session,provider,currentRequest,query,
      Math.max(1,Math.min(5,Math.trunc(limit))));
    const value=JSON.parse(raw) as unknown;
    if(!Array.isArray(value))return [];
    let remaining=3600;
    const matches:LocalChatHistoryMatch[]=[];
    for(const entry of value.slice(0,5)){
      if(!entry||typeof entry!=='object')continue;
      const role=(entry as {role?:unknown}).role;
      const text=(entry as {text?:unknown}).text;
      if((role!=='user'&&role!=='assistant')||typeof text!=='string'||
          !text.trim()||text.length>900||remaining<=0)continue;
      matches.push({role,text:text.slice(0,remaining)});
      remaining-=text.length;
    }
    return matches;
  }catch{throw new Error('Local chat history search failed');}
}
export async function activeLocalChatSession():Promise<string|null>{
  if(!historyAvailable())return null;
  try{
    const api=bridge();
    const method=api.getActiveChatSession;
    if(typeof method!=='function')return null;
    const session=await method.call(api);
    return /^[A-Za-z0-9_-]{1,100}$/.test(session)?session:null;
  }catch{return null;}
}
export async function beginNewLocalChatSession():Promise<string|null>{
  if(!historyAvailable())return null;
  try{
    const api=bridge();
    if(typeof api.beginNewChatSession!=='function')return null;
    const session=await api.beginNewChatSession();
    return /^[A-Za-z0-9_-]{1,100}$/.test(session)?session:null;
  }catch{return null;}
}
export async function recentVoiceTasks(limit=40):Promise<NexaTaskHistoryEntry[]>{
  const raw=await bridge().recentTasks(limit);
  return JSON.parse(raw) as NexaTaskHistoryEntry[];
}
export async function recentAndroidProcessExits():Promise<NexaProcessExit[]>{
  const raw=await bridge().recentAndroidProcessExits();
  return JSON.parse(raw) as NexaProcessExit[];
}
export const shareAndroidProcessExits=()=>bridge().shareAndroidProcessExits();
export const copyConversationHistory=()=>bridge().copyAllHistory();
export const shareConversationHistory=()=>bridge().shareAllHistory();
