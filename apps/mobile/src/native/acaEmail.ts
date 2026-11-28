import { NativeModules, Platform } from "react-native";
import { getAcaApiOrigin, isAcaApiOriginConfigured } from "./acaConfig";

/** First-party, feature-gated ACA read-only email client. Device credentials
 * are separate from BYOK AI keys and never enter the Android tool planner.
 */
export const ACA_ORIGIN = getAcaApiOrigin();
const PREFIX = "nexa_m1_";
export type AcaSession = {
  version: 1; origin: string; token: string; expiresAt: string;
  organizationId: string; agentId: string;
  chatConversation?: { organizationId: string; agentId: string; conversationId: string };
};
export type AcaOrganization = {
  id: string; name: string; role: string;
  agents: Array<{id:string;name:string}>;
  features?: {personalMemory:boolean};
};
type NativeAcaVault = {
  saveAcaSession(payload:string):Promise<boolean>;
  loadAcaSession():Promise<string|null>;
  clearAcaSession():Promise<boolean>;
};
const sessionPattern = /^nexa_m1_[A-Za-z0-9_-]{43}$/;
const optionalUuid = /^(?:|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** Makes the transport status available to the UI without exposing remote
 * response bodies (which could contain mailbox data or attacker text). */
export class AcaRequestError extends Error {
  constructor(readonly httpStatus:number, message:string) {
    super(message);
    this.name='AcaRequestError';
  }
}
function nativeVault():NativeAcaVault {
  const module=NativeModules.PAAAgentJournal;
  if (Platform.OS !== "android" || !module ||
      typeof module.saveAcaSession !== "function" ||
      typeof module.loadAcaSession !== "function" ||
      typeof module.clearAcaSession !== "function")
    throw new Error("Secure ACA account storage is unavailable.");
  return module as NativeAcaVault;
}
export function acaVaultAvailable():boolean {
  const module=NativeModules.PAAAgentJournal;
  return Platform.OS === "android" && Boolean(module &&
    typeof module.saveAcaSession === "function" &&
    typeof module.loadAcaSession === "function" &&
    typeof module.clearAcaSession === "function");
}
export function validAcaSession(input:unknown):input is AcaSession {
  if (!input || typeof input !== "object" || Array.isArray(input))return false;
  const x=input as Record<string,unknown>;
  const baseValid=x.version === 1 && x.origin === ACA_ORIGIN &&
    typeof x.token === "string" && sessionPattern.test(x.token) &&
    typeof x.expiresAt === "string" && Number.isFinite(Date.parse(x.expiresAt)) &&
    typeof x.organizationId === "string" && optionalUuid.test(x.organizationId) &&
    typeof x.agentId === "string" && optionalUuid.test(x.agentId);
  if(!baseValid)return false;
  if(x.chatConversation===undefined)return true;
  if(!x.chatConversation||typeof x.chatConversation!=="object"||Array.isArray(x.chatConversation))return false;
  const conversation=x.chatConversation as Record<string,unknown>;
  return typeof x.organizationId==="string"&&typeof x.agentId==="string"&&
    conversation.organizationId===x.organizationId&&conversation.agentId===x.agentId&&
    typeof conversation.conversationId==="string"&&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(conversation.conversationId);
}
export async function loadAcaSession():Promise<AcaSession|null> {
  const saved=await nativeVault().loadAcaSession();
  if (saved === null) return null;
  try {
    const parsed:unknown=JSON.parse(saved);
    if(validAcaSession(parsed) && Date.parse(parsed.expiresAt)>Date.now())return parsed;
  } catch { /* Corrupt or outdated local data is never an active login. */ }
  await clearAcaSession();
  return null;
}
export async function storeAcaSession(session:AcaSession):Promise<void> {
  if (!validAcaSession(session)) throw new Error("Invalid ACA session");
  if (!await nativeVault().saveAcaSession(JSON.stringify(session)))throw new Error("Secure session storage failed");
}
export async function clearAcaSession():Promise<void> {
  if (!await nativeVault().clearAcaSession())throw new Error("Secure session removal failed");
}
async function requestJson(path:string,options:RequestInit = {}):Promise<unknown> {
  if (!isAcaApiOriginConfigured())
    throw new Error("ACA Development API origin is not configured in this build.");
  const response=await fetch(ACA_ORIGIN+path,{...options,headers:{
    "Accept":"application/json",
    ...(options.body ? {"Content-Type":"application/json"} : {}),
    ...options.headers
  }});
  if (!response.ok) {
    if (response.status===401)throw new AcaRequestError(401,"Session expired or login rejected. Reconnect your ACA account.");
    if (response.status===403)throw new AcaRequestError(403,"ACA access denied. Check your organization and email permissions.");
    if (response.status===404)throw new AcaRequestError(404,"Nexa mobile email access is not enabled on the ACA server.");
    throw new Error("ACA request unavailable (HTTP "+response.status+").");
  }
  const body=await response.text();
  if (body.length>280000)throw new Error("ACA response too large.");
  return JSON.parse(body) as unknown;
}
function bearer(session:AcaSession) {
  if (!validAcaSession(session) || Date.parse(session.expiresAt)<=Date.now())
    throw new Error("ACA session expired. Reconnect in Settings.");
  return {Authorization:"Bearer "+session.token};
}
export async function connectAca(email:string,password:string):Promise<AcaSession> {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password)
    throw new Error("Enter your ACA account email and password.");
  const data=await requestJson("/api/mobile/v1/session",{
    method:"POST",body:JSON.stringify({email:email.trim(),password})
  }) as {accessToken?:unknown;expiresAt?:unknown};
  const session:AcaSession={
    version:1,origin:ACA_ORIGIN,token:String(data.accessToken ?? ""),
    expiresAt:String(data.expiresAt ?? ""),organizationId:"",agentId:""
  };
  if (!validAcaSession(session))throw new Error("ACA returned an invalid device session.");
  try {
    await storeAcaSession(session);
  } catch {
    // A newly issued device bearer must not survive on the server if this
    // Android device cannot secure it in its Keystore-backed vault.
    try {
      await requestJson("/api/mobile/v1/session",{
        method:"DELETE",headers:bearer(session)
      });
    } catch { /* Remote revoke failure is handled by server token expiry. */ }
    throw new Error("Cannot securely store ACA login on this phone. No account was connected.");
  }
  return session;
}
export async function acaTargets(session:AcaSession):Promise<AcaOrganization[]> {
  const response=await requestJson("/api/mobile/v1/targets",{
    method:"GET",headers:bearer(session)
  }) as {organizations?:AcaOrganization[]};
  if (!Array.isArray(response.organizations))throw new Error("Invalid ACA organization response.");
  return response.organizations.filter(o=>typeof o.id==="string"&&optionalUuid.test(o.id)&&o.id.length===36&&
    typeof o.name==="string"&&Array.isArray(o.agents) &&
    o.agents.every(a=>typeof a.id==="string"&&a.id.length===36&&optionalUuid.test(a.id)&&typeof a.name==="string"))
    .map(org=>({...org,...(org.features&&typeof org.features.personalMemory==="boolean"
      ?{features:{personalMemory:org.features.personalMemory}}:{})}));
}

/** Selection is accepted only when the current server-side org/agent picker
 * still contains exactly that pair. Revocations invalidate cached selection. */
export function authorizedAcaSelection(session:AcaSession,organizations:AcaOrganization[]):boolean {
  return Boolean(session.organizationId && session.agentId && organizations.some(org=>
    org.id===session.organizationId && org.agents.some(agent=>agent.id===session.agentId)));
}
export async function disconnectAca(session:AcaSession|null):Promise<{serverRevoked:boolean}> {
  let serverRevoked = !session || !validAcaSession(session);
  if (session && validAcaSession(session)) {
    try {
      await requestJson("/api/mobile/v1/session",{method:"DELETE",headers:bearer(session)});
      serverRevoked=true;
    } catch {
      // Offline logout still removes the device token. The UI must explain
      // that remote revocation was not confirmed; no false success claim.
    }
  }
  await clearAcaSession();
  return {serverRevoked};
}
