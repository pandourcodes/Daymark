import { Check, ChevronDown, LogIn, Minus, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { type Snapshot } from './model';
import {
  authenticate, authenticateGoogle, cachedUsername, configured, emailEnabled, finishOnboarding,
  googleEnabled, isGuest, loadSocial, rpc, saveProfilePhoto, saveUsername, signedIn, signOut, shareToday,
  resolveBackup, watchBackup, type BackupStatus, type Friend, type FriendSharing, type Privacy, type SharedTask, type SocialState
} from './social-api';
import { Avatar, PhotoSettings } from './social-photo';
import './social.css';

function useRequest() {
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  async function run(action:()=>Promise<void>) {
    setBusy(true);setError('');setMessage('');
    try { await action(); }
    catch(reason){setError(reason instanceof Error?reason.message:String(reason));}
    finally {setBusy(false);}
  }
  return {busy,message,error,run,setMessage};
}

function Feedback({error,message}:{error:string;message:string}) {
  return <>{error&&<p className="form-error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}</>;
}

function UsernameForm({initial='',save,busy}:{initial?:string;save:(value:string)=>void;busy:boolean}) {
  const [value,setValue]=useState(initial);
  return <form className="social-form" onSubmit={event=>{event.preventDefault();save(value.trim().toLowerCase());}}>
    <label>Username<input autoComplete="username" value={value} onChange={event=>setValue(event.target.value)}
      minLength={3} maxLength={24} pattern="[A-Za-z0-9_]{3,24}" required/></label>
    <button className="primary" disabled={busy}>Save username</button>
  </form>;
}

export function AccountSetup({close}:{close:()=>void}) {
  const {busy,error,message,run,setMessage}=useRequest();
  const [signup,setSignup]=useState(false);
  const [googlePending,setGooglePending]=useState(false);
  const [chooseName,setChooseName]=useState(false);
  function finish() {finishOnboarding();close();}
  async function proceed() {
    const state=await loadSocial();
    if(state.username) finish();
    else setChooseName(true);
  }
  useEffect(()=>{
    if(signedIn()) void run(proceed);
    return ()=>{void window.daymark?.cancelGoogle().catch(()=>{});};
  },[]);
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    void run(async()=>{
      if(await authenticate(signup?'signup':'login',String(fields.get('email')).trim(),String(fields.get('password')))) await proceed();
      else setMessage('Confirm your email address, then return here to sign in.');
    });
  }
  return <section className="stack social-auth">
    <Feedback error={error} message={message}/>
    {chooseName?<><p>Choose the username your friends will search for.</p>
      <UsernameForm busy={busy} save={value=>void run(async()=>{await saveUsername(value);finish();})}/>
    </>:<>
      <p>Sign in to back up tasks and progress to your account, use a guest profile, or track tasks offline.</p>
      {configured&&!signedIn()&&<>
        {googleEnabled&&<button className="primary" disabled={busy} onClick={()=>void run(async()=>{
          setGooglePending(true);
          try{await authenticateGoogle();await proceed();}
          finally{setGooglePending(false);}
        })}>Continue with Google</button>}
        {googlePending&&<div className="social-actions"><span role="status">Finish in your browser.</span>
          <button className="secondary" onClick={()=>void window.daymark?.cancelGoogle()}>Cancel Google sign-in</button></div>}
        {emailEnabled&&<form className="stack" onSubmit={submit}>
          <label>Email<input type="email" name="email" autoComplete="email" required/></label>
          <label>Password<input type="password" name="password" autoComplete={signup?'new-password':'current-password'} required/></label>
          <button className="primary" disabled={busy}>{signup?'Create account':'Sign in with email'}</button>
          <button type="button" className="secondary" disabled={busy} onClick={()=>setSignup(!signup)}>{signup?'I already have an account':'Create an account'}</button>
        </form>}
        <button className="secondary" disabled={busy} onClick={()=>void run(async()=>{await authenticate('guest','','');await proceed();})}>Continue as guest</button>
        <p className="social-note">Online guests get a random username. Keep this device’s app data to retain access.</p>
      </>}
      {configured&&signedIn()&&<button className="secondary" disabled={busy} onClick={()=>void run(proceed)}>Retry account setup</button>}
    </>}
    <button className="secondary" onClick={finish}>{chooseName?'Choose later':'Use Daymark offline'}</button>
  </section>;
}

type Act = (op:string,arg:Record<string,unknown>)=>void;

function FriendRow({friend,busy,act}:{friend:Friend;busy:boolean;act:Act}) {
  return <div className="social-line"><span className="social-person"><Avatar name={friend.username} photo={friend.avatar}/> @{friend.username}</span><div className="social-actions">
    {!friend.accepted&&friend.incoming?<><button className="primary" disabled={busy} onClick={()=>act('accept',{id:friend.id})}>Accept</button>
      <button className="secondary" disabled={busy} onClick={()=>act('decline',{id:friend.id})}>Decline</button></>:
      <button className="secondary" disabled={busy} onClick={()=>act('remove',{id:friend.id})}>{friend.accepted?'Remove':'Cancel request'}</button>}
  </div></div>;
}

function TaskBreakdown({tasks}: {tasks:SharedTask[]|null}) {
  if(!tasks?.length) return <p className="social-note social-task-empty">No shared tasks today.</p>;
  return <ul className="social-task-list" aria-label="Today’s shared tasks">
    {tasks.map((task,index)=>{
      const status=task.completed?'completed':task.status==='incomplete'?'incomplete':'pending';
      return <li key={index} className="social-task-row">
        <span className={'status '+status} aria-hidden="true">{status==='completed'?<Check/>:status==='incomplete'?<X/>:<Minus/>}</span>
        <strong>{task.title}</strong>
        <small className={'social-task-pill '+status}>{status==='completed'?'Completed':status==='incomplete'?'Incomplete':'To do'}</small>
      </li>;
    })}
  </ul>;
}

const sections=['Friends','Requests','Friend activity','Sharing'] as const;
type Section=typeof sections[number];
export function FriendsPage({snapshot,openSettings,onSignIn}:{snapshot:Snapshot;openSettings:()=>void;onSignIn:()=>void}) {
  const day=snapshot.today;
  const {busy,message,error,run,setMessage}=useRequest();
  const [state,setState]=useState<SocialState>();
  const [section,setSection]=useState<Section>('Friends');
  const [query,setQuery]=useState('');
  const [found,setFound]=useState<string|null>();

  async function reload() {setState(await loadSocial(day));}
  function changePrivacy(patch:Partial<Privacy>) {
    if(!state?.privacy) return;
    const next={...state.privacy,...patch};
    void run(async()=>{
      await rpc('privacy',next);
      const updated=await loadSocial(day);
      setState(updated);
      await shareToday(snapshot,updated);
    });
  }
  function changeFriendSharing(id:string,scope:keyof FriendSharing,value:boolean|null) {
    void run(async()=>{
      await rpc('friend_privacy',{id,[scope]:value,day});
      const updated=await loadSocial(day);
      setState(updated);
      await shareToday(snapshot,updated);
    });
  }
  useEffect(()=>{if(configured&&signedIn()) void run(()=>reload());},[]);
  function act(op:string,arg:Record<string,unknown>) {
    void run(async()=>{
      await rpc(op,{...arg,day});
      await reload();
      if(op==='request') {setFound(undefined);setQuery('');setMessage('Friend request sent.');}
    });
  }
  if(configured&&!signedIn()) return <section className="card social-page social-sign-in">
    <div className="social-person"><span className="social-card-icon"><LogIn size={18}/></span><h2>Find friends</h2></div>
    <AccountSetup close={onSignIn}/>
  </section>;
  if(!configured||(state&&!state.username)) {
    return <section className="card"><h2>Your social profile</h2>
      <p>{configured?'Set up your account and username in Settings to find friends.':'The online service is still being set up.'}</p>
      {configured&&<button className="secondary" onClick={openSettings}>Open Settings</button>}
    </section>;
  }
  const friends=state?.friends.filter(friend=>friend.accepted)||[];
  const requests=state?.friends.filter(friend=>!friend.accepted)||[];

  return <div className="stack social-page">
    <Feedback error={error} message={message}/>
    <section className="card social-hero">
      <div className="card-heading"><div className="social-person"><Avatar name={state?.username||'Daymark'} photo={state?.avatar}/><h2>{state?.username?'@'+state.username:'Your social profile'}</h2></div>
        <button className="secondary" disabled={busy} onClick={()=>void run(()=>reload())}>{busy?'Updating…':'Refresh'}</button></div>
      {state&&<div className="social-tabs" role="group" aria-label="Friends sections">
        {sections.map(item=><button key={item} type="button" aria-pressed={section===item} onClick={()=>setSection(item)}>
          {item}{item==='Requests'&&requests.filter(friend=>friend.incoming).length>0&&
            <span className="social-count">{requests.filter(friend=>friend.incoming).length}</span>}
        </button>)}
      </div>}
    </section>
    {state&&<section className="card social-panel" key={section}>
      <h2>{section}</h2>
      {section==='Friends'&&<>
        <form className="social-form" onSubmit={event=>{
          event.preventDefault();
          void run(async()=>setFound(await rpc<string|null>('search',{username:query.trim().toLowerCase(),day})));
        }}>
          <label>Find by exact username<input value={query} onChange={event=>{setQuery(event.target.value);setFound(undefined);}} maxLength={24} required/></label>
          <button className="primary" disabled={busy}>Search</button>
        </form>
        {found===null&&<p>No user found.</p>}
        {found&&<div className="social-line"><span>@{found}</span>
          {state.friends.some(friend=>friend.username===found)?<small>Already in your list</small>:
            <button className="secondary" disabled={busy} onClick={()=>act('request',{username:found})}>Add friend</button>}
        </div>}
        {friends.map(friend=><FriendRow key={friend.id} friend={friend} busy={busy} act={act}/>)}
        {!friends.length&&<p className="social-note">No friends added yet.</p>}
      </>}
      {section==='Requests'&&<>
        <h3>Friend requests</h3>
        {requests.map(friend=><FriendRow key={friend.id} friend={friend} busy={busy} act={act}/>)}
        {!requests.length&&<p className="social-note">No pending friend requests.</p>}
      </>}
      {section==='Sharing'&&state.privacy&&<div className="social-privacy">
        <p className="social-note">Set the default for friends, or make exceptions below.</p>
        <label><span>Task names and completion status</span><input type="checkbox" role="switch" checked={state.privacy.tasks} disabled={busy} onChange={event=>changePrivacy({tasks:event.target.checked})}/></label>
        <label><span>Completion percentage</span><input type="checkbox" role="switch" checked={state.privacy.progress} disabled={busy} onChange={event=>changePrivacy({progress:event.target.checked})}/></label>
        <h3>Individual friends</h3>
        {!friends.length&&<p className="social-note">Add a friend to set their access.</p>}
        {friends.length>0&&!state.publish&&<p className="social-note">Individual sharing requires a server update.</p>}
        {state.publish&&friends.map(friend=><details className="social-friend-activity social-friend-sharing" key={friend.id}>
          <summary><span className="social-person"><Avatar name={friend.username} photo={friend.avatar}/> @{friend.username}</span>
            <ChevronDown className="social-detail-icon" size={16}/>
          </summary>
          {(['tasks','progress'] as const).map(scope=><label key={scope}>
            <span>{scope==='tasks'?'Task names and completion status':'Completion percentage'}</span>
            <select value={String(friend.sharing?.[scope]??'default')} disabled={busy}
              onChange={event=>changeFriendSharing(friend.id,scope,event.target.value==='default'?null:event.target.value==='true')}>
              <option value="default">Use default ({state.privacy?.[scope]?'show':'hide'})</option>
              <option value="true">Show</option>
              <option value="false">Hide</option>
            </select>
          </label>)}
        </details>)}
      </div>}
      {section==='Friend activity'&&<>
        {friends.map(friend=><details className="social-friend-activity" key={friend.id}>
          <summary><span className="social-person"><Avatar name={friend.username} photo={friend.avatar}/> @{friend.username}</span>
            {friend.progress!=null&&<strong className="social-friend-progress">{friend.progress}% today</strong>}
            <ChevronDown className="social-detail-icon" size={16}/>
          </summary>
          {friend.progress!=null&&<progress className="social-meter" value={friend.progress} max={100} aria-label="Today’s completion"/>}
          <TaskBreakdown tasks={friend.tasks}/>
        </details>)}
        {!friends.length&&<p className="social-note">Friends’ shared tasks and progress will appear here.</p>}
      </>}
    </section>}
  </div>;
}

export function SocialUsernameSettings({open,snapshot,accountChanged}:{open:()=>void;snapshot:Snapshot;accountChanged:()=>void}) {
  const [username,setUsername]=useState(cachedUsername);
  const [avatar,setAvatar]=useState<string|null>(null);
  const [backup,setBackup]=useState<BackupStatus>('offline');
  useEffect(()=>watchBackup(setBackup),[]);
  const {busy,message,error,run,setMessage}=useRequest();
  const active=signedIn();
  useEffect(()=>{
    if(active) void run(async()=>{
      const state=await loadSocial(snapshot.today);
      setUsername(state.username);setAvatar(state.avatar);
    });
  },[active]);
  return <section className="card social-panel">
    <div className="card-heading"><h2>Account</h2>{active&&<button className="secondary" disabled={busy} onClick={()=>{
      if(isGuest()&&!window.confirm('Signing out permanently ends access to this guest profile. Continue?')) return;
      void run(async()=>{await signOut();setUsername(null);accountChanged();});
    }}>Sign out</button>}</div>
    <p className="social-note">Your username is what friends search for. You can change it once every 14 days. Your display name is separate.</p>
    {active&&username?<UsernameForm key={username} initial={username} busy={busy} save={value=>void run(async()=>{
      setUsername((await saveUsername(value)).username);setMessage('Username saved.');
    })}/>:<button className="secondary" onClick={open}>{active?'Finish account setup':'Sign in or create a guest profile'}</button>}
    {active&&username&&<PhotoSettings name={username} photo={avatar} busy={busy} save={photo=>void run(async()=>{
      await saveProfilePhoto(photo);setAvatar(photo);
    })}/>}
    {active&&!isGuest()&&<div className="social-backup">
      <h3>Task backup</h3>
      <p className="social-note">{backup==='conflict'?'This device and your account have different copies. Choose the one to keep.':
        backup==='saved'?'Your tasks and progress are backed up to this account.':
        backup==='error'?'The backup could not sync. Your tasks are still available on this device.':'Backup runs when Daymark is online.'}</p>
      {backup==='conflict'&&<div className="social-actions">
        <button className="secondary" disabled={busy} onClick={()=>{if(window.confirm('Replace this device’s tasks with the cloud copy?')) void run(()=>resolveBackup('cloud'));}}>Use cloud copy</button>
        <button className="secondary" disabled={busy} onClick={()=>{if(window.confirm('Replace the account backup with this device’s tasks?')) void run(()=>resolveBackup('device'));}}>Use this device’s copy</button>
      </div>}
    </div>}
    <Feedback error={error} message={message}/>
  </section>;
}
