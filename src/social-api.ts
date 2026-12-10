import { daysOf, offset, tally, type Snapshot, type Status, type WorkspaceBackup } from './model';

const url=import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/,'');
const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const configured=Boolean(url&&key);
export const googleEnabled=import.meta.env.VITE_DAYMARK_GOOGLE_AUTH==='true';
export const emailEnabled=import.meta.env.VITE_DAYMARK_EMAIL_AUTH==='true';
const sessionKey='daymark-social:'+url;
const profileKey=sessionKey+':username';

export type Session = { access_token:string; refresh_token:string; expires_at?:number; expires_in?:number; user:{id:string;is_anonymous?:boolean} };
export type Privacy = {progress:boolean;tasks:boolean};
export type SharedTask = {title:string;completed:boolean;status?:Status};
export type Friend = {id:string;username:string;accepted:boolean;incoming:boolean;avatar:string|null;progress:number|null;tasks:SharedTask[]|null};
export type Challenge = {id:string;title:string;start:string;duration:number;percentScoring:boolean;owner:boolean;accepted:boolean;scores:{username:string;score:number;average:number|null;today:number|null;avatar:string|null;tasks:SharedTask[]|null}[]};
export type SocialState = {username:string|null; avatar:string|null; privacy:Privacy|null; friends:Friend[]; challenges:Challenge[]};
type Fields = Record<string,unknown>;

const onboardingKey='daymark-account-onboarding-v1';
export const needsOnboarding=()=>configured && !signedIn() && !localStorage.getItem(onboardingKey);
export const finishOnboarding=()=>localStorage.setItem(onboardingKey,'done');
export const cachedUsername=()=>localStorage.getItem(profileKey);
function session():Session|null {
  try { return JSON.parse(localStorage.getItem(sessionKey)||'null'); }
  catch { return null; }
}
export const signedIn=()=>Boolean(session());
export const isGuest=()=>Boolean(session()?.user.is_anonymous);

export const profilePhotoChanged='daymark:profile-photo';
export function cachedProfilePhoto() {
  const id=session()?.user.id;
  return id?localStorage.getItem(sessionKey+':avatar:'+id):null;
}
let photoRevision=0;
function cacheProfilePhoto(id:string,photo:string|null) {
  if(session()?.user.id!==id || cachedProfilePhoto()===photo) return;
  const storageKey=sessionKey+':avatar:'+id;
  if(photo) localStorage.setItem(storageKey,photo);
  else localStorage.removeItem(storageKey);
  window.dispatchEvent(new Event(profilePhotoChanged));
}
export async function saveProfilePhoto(photo:string|null) {
  const id=session()?.user.id;
  if(!id) throw Error('Sign in to continue.');
  await scopedRpc(id,'avatar',{avatar:photo});
  photoRevision++;
  cacheProfilePhoto(id,photo);
}
class ServiceError extends Error {
  constructor(message:string,readonly code?:string){super(message);}
}

async function post<T>(path:string,body:object,token?:string):Promise<T> {
  if(!configured) throw Error('Friends & Challenges is not connected yet.');
  const headers:Record<string,string>={'Content-Type':'application/json',apikey:key!};
  if(token) headers.Authorization='Bearer '+token;
  let response:Response;
  try {
    response=await fetch(url+path,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  } catch {
    throw Error('Couldn’t reach Friends & Challenges. Check your connection and try again.');
  }
  const data=await response.json().catch(()=>null);
  if(!response.ok) throw new ServiceError(data?.msg||data?.message||'Friends & Challenges is temporarily unavailable.',data?.error_code);
  return data as T;
}

async function signupFailure(reason:unknown):Promise<never> {
  const allowed=await post<boolean>('/rest/v1/rpc/daymark_signup_open',{}).catch(()=>undefined);
  if(allowed===false) throw Error('The online user limit has been reached. You can still use Daymark offline.');
  throw reason;
}

function remember(value:Session) {
  localStorage.setItem(sessionKey,JSON.stringify({...value,expires_at:value.expires_at??Math.floor(Date.now()/1000)+(value.expires_in??3600)}));
  return value;
}
let refresh:{credential:string;request:Promise<Session>}|undefined;
async function token() {
  const active=session();
  if(!active) throw Error('Sign in to continue.');
  if((active.expires_at??0)>Date.now()/1000+45) return active.access_token;
  const credential=active.refresh_token;
  if(refresh?.credential===credential) return (await refresh.request).access_token;
  const request=post<Session>('/auth/v1/token?grant_type=refresh_token',{refresh_token:credential})
    .then(value=>{
      if(session()?.refresh_token!==credential || value.user.id!==active.user.id) throw Error('The active account changed.');
      return remember(value);
    }).catch(error=>{
      if(session()?.refresh_token===credential && error instanceof ServiceError &&
        ['refresh_token_not_found','refresh_token_already_used','session_not_found'].includes(error.code??'')) clearSession();
      throw error;
    }).finally(()=>{if(refresh?.request===request) refresh=undefined;});
  refresh={credential,request};
  return (await request).access_token;
}

export async function authenticate(mode:'guest'|'login'|'signup',email:string,password:string) {
  const path=mode==='login'?'/auth/v1/token?grant_type=password':'/auth/v1/signup';
  const value=await post<Session>(path,mode==='guest'?{}:{email,password}).catch(reason=>{
    if(mode!=='login'&&reason instanceof ServiceError) return signupFailure(reason);
    throw reason;
  });
  if(!value.access_token) return false;
  localStorage.removeItem(profileKey);
  remember(value);
  await initializeWorkspace(false);
  return true;
}
export async function authenticateGoogle() {
  if(!url||!key||!window.daymark) throw Error('Google sign-in is unavailable.');
  const value=await window.daymark.googleSignIn(url,key).catch(reason=>{
    if(reason instanceof Error&&reason.message.includes('Google could not create a Daymark account.')) return signupFailure(reason);
    throw reason;
  });
  localStorage.removeItem(profileKey);
  remember(value);
  await initializeWorkspace(false);
}
function clearSession() {
  localStorage.removeItem(sessionKey);
  localStorage.removeItem(profileKey);
  window.dispatchEvent(new Event(profilePhotoChanged));
}
export async function signOut() {
  const active=session();
  pendingSnapshot=undefined;
  if(active && !active.user.is_anonymous && navigator.onLine) {
    await background;
    await syncWorkspace(active.user.id).catch(()=>{});
  }
  if(active&&navigator.onLine) await post('/auth/v1/logout?scope=local',{},await token()).catch(()=>{});
  clearSession();
  await window.daymark?.openWorkspace(null);
}

export async function rpc<T=unknown>(op:string,arg:Fields={}):Promise<T> {
  const id=session()?.user.id;
  if(!id) throw Error('Sign in to continue.');
  return scopedRpc<T>(id,op,arg);
}
export async function loadSocial(day?:string) {
  const id=session()?.user.id;
  const revision=photoRevision;
  const state=await rpc<SocialState>('state',day?{day}:{});
  if(id&&session()?.user.id===id){
    if(revision===photoRevision) cacheProfilePhoto(id,state.avatar);
    if(state.username) localStorage.setItem(profileKey,state.username);
  }
  return state;
}
export async function saveUsername(username:string) {
  const state=await rpc<SocialState>('profile',{username});
  if(state.username) localStorage.setItem(profileKey,state.username);
  return state;
}
export async function syncScores(snapshot:Snapshot, state:SocialState, owner=session()?.user.id,readback=true) {
  if(!state.username||!owner||session()?.user.id!==owner) return state;
  const byDay=daysOf(snapshot.records);
  const todayRows=byDay.get(snapshot.today)||[];
  const active=state.challenges.filter(challenge=>challenge.accepted&&challenge.start<=snapshot.today&&offset(challenge.start,challenge.duration+1)>=snapshot.today);
  const days=new Map<string,number|null>();
  for(const challenge of active) {
    if(!challenge.percentScoring) {
      const score=Array.from({length:challenge.duration},(_,index)=>offset(challenge.start,index))
        .filter(day=>day<=snapshot.today && tally(byDay.get(day)||[]).pct===100).length;
      if(challenge.scores.find(row=>row.username===state.username)?.score!==score) {
        await scopedRpc(owner,'score',{id:challenge.id,score});
      }
    }
    for(let i=0;i<(challenge.percentScoring?challenge.duration:0);i++) {
      const day=offset(challenge.start,i);
      if(day>snapshot.today||day<offset(snapshot.today,-91)) continue;
      const rows=byDay.get(day)||[];
      days.set(day,rows.length?tally(rows).pct:null);
    }
  }
  const inChallenge=active.some(challenge=>snapshot.today<offset(challenge.start,challenge.duration));
  if(inChallenge&&!days.has(snapshot.today)) days.set(snapshot.today,todayRows.length?tally(todayRows).pct:null);
  const tasks=todayRows.slice(0,100).map(row=>({title:row.title,completed:row.status==='completed',status:row.status}));
  if(days.size||state.privacy?.progress||state.privacy?.tasks) {
    await scopedRpc(owner,'progress',{
      day:snapshot.today,
      days:[...days].map(([day,pct])=>({day,pct})),
      pct:state.privacy?.progress&&todayRows.length?tally(todayRows).pct:null,
      ...(state.privacy?.tasks?{tasks}:{}),
      ...(inChallenge?{challengeTasks:tasks}:{})
    });
  }
  return readback&&active.length&&session()?.user.id===owner?loadSocial(snapshot.today):state;
}
type RemoteBackup={revision:number;data:WorkspaceBackup['data']};
type SyncMarker={revision:number;digest:string};
export type BackupStatus='offline'|'saved'|'conflict'|'error';
let backupStatus:BackupStatus='offline';
const listeners=new Set<(status:BackupStatus)=>void>();

export function watchBackup(listener:(status:BackupStatus)=>void) {
  listeners.add(listener);
  listener(backupStatus);
  return ()=>{listeners.delete(listener);};
}
function setBackupStatus(status:BackupStatus) {
  backupStatus=status;
  listeners.forEach(listener=>listener(status));
}
async function scopedRpc<T=unknown>(id:string,op:string,arg:Fields={}):Promise<T> {
  if(session()?.user.id!==id) throw Error('The active account changed.');
  const credential=await token();
  if(session()?.user.id!==id) throw Error('The active account changed.');
  return post<T>('/rest/v1/rpc/daymark_social',{op,arg},credential);
}
let syncing:Promise<void>|undefined;
let syncingOwner:string|undefined;
async function syncWorkspace(id:string,choice?:'device'|'cloud') {
  if(!window.daymark || session()?.user.is_anonymous) return;
  if(syncing && syncingOwner===id) {
    await syncing;
    if(!choice) return;
  }
  const bridge=window.daymark;
  const markerKey=sessionKey+':backup:'+id;
  syncingOwner=id;
  const work=(async()=>{
    const local=await bridge.workspaceBackup(id);
    const stored=localStorage.getItem(markerKey);
    const marker=stored?JSON.parse(stored) as SyncMarker:null;
    const remoteRevision=await scopedRpc<number|null>(id,'backup_head');
    if(session()?.user.id!==id) return;
    const remember=(revision:number,digest:string)=>{
      if(session()?.user.id!==id) return;
      localStorage.setItem(markerKey,JSON.stringify({revision,digest}));
      setBackupStatus('saved');
    };
    const empty=!local.data.versions.length&&!local.data.records.length;
    const changed=marker?local.digest!==marker.digest:!empty;
    if(remoteRevision&&(choice==='cloud'||remoteRevision!==marker?.revision)){
      if(choice==='cloud'||(!choice&&!changed)){
        const remote=await scopedRpc<RemoteBackup|null>(id,'backup_read');
        if(!remote) throw Error('The cloud backup is unavailable.');
        const restored=await bridge.workspaceRestore(id,local.digest,remote.data);
        remember(remote.revision,restored.digest);
        return;
      }
      if(!choice){setBackupStatus('conflict');return;}
    }
    if(choice==='cloud'&&!remoteRevision) throw Error('There is no cloud copy for this account.');
    if(!changed&&remoteRevision&&!choice){remember(remoteRevision,local.digest);return;}
    if(empty&&!remoteRevision&&!changed){setBackupStatus('saved');return;}
    const revision=await scopedRpc<number>(id,'backup_write',{revision:remoteRevision??0,data:local.data});
    remember(revision,local.digest);
  })();
  syncing=work;
  try { await work; }
  catch(error){if(session()?.user.id===id) setBackupStatus(navigator.onLine?'error':'offline');throw error;}
  finally{if(syncing===work){syncing=undefined;syncingOwner=undefined;}}
}
export async function initializeWorkspace(adopt=true) {
  const active=session();
  const id=active?.user.id??null;
  const migrationKey='daymark-workspace-migration-v1';
  const snapshot=await window.daymark?.openWorkspace(id,Boolean(adopt&&id&&!localStorage.getItem(migrationKey)));
  localStorage.setItem(migrationKey,'done');
  if(id&&!active?.user.is_anonymous&&navigator.onLine&&session()?.user.id===id) {
    if(adopt) void syncWorkspace(id).catch(()=>{});
    else {await syncWorkspace(id).catch(()=>{});return window.daymark?.apply();}
  }
  return snapshot;
}
export async function resolveBackup(choice:'device'|'cloud') {
  const id=session()?.user.id;
  if(id) await syncWorkspace(id,choice);
}
let background:Promise<unknown>|undefined;
let pendingSnapshot:{snapshot:Snapshot;owner:string}|undefined;
export function syncInBackground(snapshot:Snapshot) {
  const active=session();
  if(!configured||!active||!navigator.onLine||snapshot.workspaceId!==active.user.id) return;
  pendingSnapshot={snapshot,owner:active.user.id};
  if(background) return;
  background=(async()=>{
    while(pendingSnapshot){
      const {snapshot:latest,owner}=pendingSnapshot;
      pendingSnapshot=undefined;
      if(session()?.user.id!==owner) continue;
      if(!session()?.user.is_anonymous) await syncWorkspace(owner).catch(()=>{});
      if(session()?.user.id===owner) {
        const privacy=await scopedRpc<SocialState>(owner,'state',{day:latest.today,compact:true});
        const current=await window.daymark?.apply();
        if(current?.workspaceId===owner) await syncScores(current,privacy,owner,false);
      }
    }
  })().catch(()=>{}).finally(()=>{background=undefined;});
}
