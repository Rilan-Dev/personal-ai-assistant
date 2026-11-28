import { getAcaApiOrigin, isAcaApiOriginConfigured } from "./acaConfig";
import type { AcaSession } from "./acaEmail";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^nexa_m1_[A-Za-z0-9_-]{43}$/;
const MAX_RESPONSE_BYTES = 1_200_000;

export type AcaPersonalMemoryChannel = "chat" | "voice" | "settings" | "unknown";
export type AcaPersonalMemory = {
  id: string;
  content: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  sourceChannel: AcaPersonalMemoryChannel;
  sourceConversationId: string | null;
  sourceTurnId: string | null;
  updatedChannel: AcaPersonalMemoryChannel;
  updatedConversationId: string | null;
  updatedTurnId: string | null;
};

export class AcaMemoryError extends Error {
  constructor(readonly httpStatus: number, message: string) {
    super(message);
    this.name = "AcaMemoryError";
  }
}

function scope(session: AcaSession) {
  const origin=getAcaApiOrigin();
  if(!isAcaApiOriginConfigured()||session.origin!==origin||
      !TOKEN.test(session.token)||Date.parse(session.expiresAt)<=Date.now()||
      !UUID.test(session.organizationId)||!UUID.test(session.agentId))
    throw new Error("Select a verified ACA organization and agent to manage memory.");
  return {origin,headers:{Authorization:"Bearer "+session.token},
    organizationId:session.organizationId,agentId:session.agentId};
}

function channel(value:unknown):value is AcaPersonalMemoryChannel {
  return value==="chat"||value==="voice"||value==="settings"||value==="unknown";
}

function nullableUuid(value:unknown):value is string|null {
  return value===null||typeof value==="string"&&UUID.test(value);
}

function parseMemory(value:unknown):AcaPersonalMemory {
  if(!value||typeof value!=="object"||Array.isArray(value))
    throw new Error("ACA returned malformed personal-memory data.");
  const x=value as Record<string,unknown>;
  if(typeof x.id!=="string"||!UUID.test(x.id)||typeof x.content!=="string"||
      x.content.length<1||x.content.length>1200||!Number.isSafeInteger(x.version)||Number(x.version)<1||
      typeof x.createdAt!=="string"||!Number.isFinite(Date.parse(x.createdAt))||
      typeof x.updatedAt!=="string"||!Number.isFinite(Date.parse(x.updatedAt))||
      !channel(x.sourceChannel)||!channel(x.updatedChannel)||
      !nullableUuid(x.sourceConversationId)||!nullableUuid(x.sourceTurnId)||
      !nullableUuid(x.updatedConversationId)||!nullableUuid(x.updatedTurnId))
    throw new Error("ACA returned malformed personal-memory data.");
  return {
    id:x.id,content:x.content,version:Number(x.version),createdAt:x.createdAt,updatedAt:x.updatedAt,
    sourceChannel:x.sourceChannel,sourceConversationId:x.sourceConversationId,sourceTurnId:x.sourceTurnId,
    updatedChannel:x.updatedChannel,updatedConversationId:x.updatedConversationId,
    updatedTurnId:x.updatedTurnId,
  };
}

async function request(session:AcaSession,method:"GET"|"POST"|"PATCH"|"DELETE",body?:Record<string,unknown>):Promise<unknown>{
  const selected=scope(session);
  const path="/api/mobile/v1/memory";
  const url=method==="GET"
    ?selected.origin+path+"?organizationId="+encodeURIComponent(selected.organizationId)+
      "&agentId="+encodeURIComponent(selected.agentId)
    :selected.origin+path;
  const response=await fetch(url,{
    method,redirect:"error",
    headers:{Accept:"application/json",...selected.headers,...(body?{"Content-Type":"application/json"}:{})},
    ...(body?{body:JSON.stringify({...body,organizationId:selected.organizationId,agentId:selected.agentId})}:{}),
  });
  const raw=await response.text();
  if(new TextEncoder().encode(raw).byteLength>MAX_RESPONSE_BYTES)
    throw new Error("ACA personal-memory response is too large.");
  let payload:unknown=null;
  try{payload=raw?JSON.parse(raw):null;}catch{throw new Error("ACA returned an invalid personal-memory response.");}
  if(!response.ok){
    const code=payload&&typeof payload==="object"&&!Array.isArray(payload)
      ?(payload as Record<string,unknown>).error:null;
    if(response.status===401)throw new AcaMemoryError(401,"ACA session expired. Reconnect the account.");
    if(response.status===403)throw new AcaMemoryError(403,"ACA denied access to this agent's personal memory.");
    if(response.status===404)throw new AcaMemoryError(404,"Personal memory is not enabled for this ACA agent.");
    if(response.status===409&&code==="duplicate_memory")throw new AcaMemoryError(409,"That note already exists. Nothing was changed.");
    if(response.status===409)throw new AcaMemoryError(409,"This memory changed elsewhere. Refresh the list before trying again.");
    throw new AcaMemoryError(response.status,"ACA personal-memory request unavailable (HTTP "+response.status+").");
  }
  return payload;
}

export async function listAcaPersonalMemories(session:AcaSession):Promise<AcaPersonalMemory[]> {
  const payload=await request(session,"GET");
  if(!payload||typeof payload!=="object"||Array.isArray(payload)||
      !Array.isArray((payload as Record<string,unknown>).memories)||
      (payload as {memories:unknown[]}).memories.length>200)
    throw new Error("ACA returned malformed personal-memory list.");
  return (payload as {memories:unknown[]}).memories.map(parseMemory);
}

export async function saveAcaPersonalMemory(session:AcaSession,content:string):Promise<void> {
  await request(session,"POST",{content});
}

export async function updateAcaPersonalMemory(session:AcaSession,memory:AcaPersonalMemory,content:string):Promise<void> {
  await request(session,"PATCH",{id:memory.id,version:memory.version,content});
}

export async function forgetAcaPersonalMemory(session:AcaSession,memory:AcaPersonalMemory):Promise<void> {
  await request(session,"DELETE",{id:memory.id,version:memory.version});
}
