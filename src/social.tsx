import { Check, ChevronDown, Flag, LogIn, Minus, Trophy, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { longDate, offset, type Snapshot } from './model';
import {
  authenticate, authenticateGoogle, cachedUsername, configured, emailEnabled, finishOnboarding,
  googleEnabled, isGuest, loadSocial, rpc, saveProfilePhoto, saveUsername, signedIn, signOut, syncScores,
  resolveBackup, watchBackup, type BackupStatus, type Challenge, type Friend, type Privacy, type SharedTask, type SocialState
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

const challengeSharing='Participants can see your daily task names and completion status while the challenge is active.';

function ConfirmChallengeAction({text,label,confirm,cancel,busy}:{
  text:string;label:string;confirm:()=>void;cancel:()=>void;busy:boolean;
}) {
  return <div className="social-confirm" role="group" aria-label={label}>
    <p>{text}</p>
    <div className="social-actions">
      <button type="button" className="secondary" onClick={cancel}>Cancel</button>
      <button type="button" className="primary" disabled={busy} onClick={confirm}>{label}</button>
    </div>
  </div>;
}

function ChallengeForm({busy,act}:{busy:boolean;act:Act}) {
  const [duration,setDuration]=useState('7');
  const [review,setReview]=useState<{title:FormDataEntryValue|null;duration:number}>();
  return <form className="social-form" onSubmit={event=>{
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    if(!busy&&!review) setReview({title:fields.get('title'),duration:Number(duration==='custom'?fields.get('custom'):duration)});

  }}>
    <label>Challenge name<input name="title" maxLength={60} required disabled={Boolean(review)}/></label>
    <label>Duration<select disabled={Boolean(review)} value={duration} onChange={event=>setDuration(event.target.value)}>
      <option value="1">One day</option><option value="7">One week</option>
      <option value="30">One month (30 days)</option><option value="custom">Custom days</option>
    </select></label>
    {duration==='custom'&&<label>Number of days<input name="custom" disabled={Boolean(review)} type="number" min="1" max="90" required defaultValue="14"/></label>}
    <button className="primary" disabled={busy||Boolean(review)}>Create challenge</button>
    {review&&<ConfirmChallengeAction text={challengeSharing} label="Confirm create" busy={busy} cancel={()=>setReview(undefined)} confirm={()=>{
      setReview(undefined);
      act('create',review);
    }}/>}

  </form>;
}

function InviteFriends({challenge,friends,busy,act}:{challenge:Challenge;friends:Friend[];busy:boolean;act:Act}) {
  const [player,setPlayer]=useState('');
  return <form className="social-form" onSubmit={event=>{
    event.preventDefault();
    if(player) act('invite',{id:challenge.id,player});
  }}>
    <label>Invite an accepted friend<select value={player} onChange={event=>setPlayer(event.target.value)} required>
      <option value="">Choose friend</option>{friends.map(friend=><option key={friend.id} value={friend.id}>@{friend.username}</option>)}
    </select></label>
    <button className="secondary" disabled={busy||!player}>Invite</button>
  </form>;
}

function ChallengeCard({challenge,friends,today,busy,act}:{
  challenge:Challenge;friends:Friend[];today:string;busy:boolean;act:Act;
}) {
  const [review,setReview]=useState<'join'|'leave'>();
  const end=offset(challenge.start,challenge.duration-1);
  const ongoing=today<=end;
  return <article className="social-membership" aria-label={challenge.title}>
    <div className="social-membership-heading">
      <span className="social-card-icon"><Flag size={17}/></span>
      <div><h3>{challenge.title}</h3><p>{longDate(challenge.start)} – {longDate(end)}</p></div>
      <span className={'social-tag'+(ongoing?' ongoing':'')}>{ongoing?'Active':'Ended'}</span>
    </div>
    {!challenge.accepted?<div className="social-actions">
      <button className="primary" disabled={busy||today>end||Boolean(review)} onClick={()=>setReview('join')}>Join</button>
      <button className="secondary" disabled={busy} onClick={()=>act('leave',{id:challenge.id})}>Decline</button>
    </div>:<>
      {challenge.owner&&friends.length>0&&today<=end&&<InviteFriends challenge={challenge} friends={friends} busy={busy} act={act}/>}
      {challenge.owner&&friends.length===0&&<p className="social-note">Add a friend before sending an invite.</p>}
      <button className="secondary social-leave" disabled={busy||Boolean(review)} onClick={()=>setReview('leave')}>Leave challenge</button>
    </>}
    {review&&<ConfirmChallengeAction
      text={review==='join'?challengeSharing:challenge.owner&&challenge.scores.length>1?'An accepted member will take over.':'Your score will be removed.'}
      label={review==='join'?'Confirm join':'Confirm leave'} busy={busy} cancel={()=>setReview(undefined)} confirm={()=>{
        setReview(undefined);
        act(review,{id:challenge.id});
      }}/>}
  </article>;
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

function Leaderboard({challenge,today}: {challenge:Challenge;today:string}) {
  const active=today>=challenge.start&&today<offset(challenge.start,challenge.duration);
  return <article className="social-board">
    <header className="social-board-title"><div><h3>{challenge.title}</h3>
      <p>{active?'In progress':'Ended'} · {challenge.duration} {challenge.duration===1?'day':'days'}</p></div>
      <span>{challenge.scores.length} {challenge.scores.length===1?'member':'members'}</span>
    </header>
    <ol className="social-rank-list">
      {challenge.scores.map((row,index)=>{
        const measure=challenge.percentScoring?row.average:Math.round(row.score*100/challenge.duration);
        const done=row.tasks?.filter(task=>task.completed).length;
        return <li className="social-rank" key={row.username}>
          <div className="social-rank-top"><span className="social-rank-number" aria-label={'Rank '+(index+1)}>{index+1}</span>
            <Avatar name={row.username} photo={row.avatar}/>
            <strong>@{row.username}</strong>
            <span className="social-rank-value">{challenge.percentScoring?measure==null?'—':measure+'%':row.score+' pts'}</span>
          </div>
          <progress className="social-meter" value={measure??0} max={100} aria-label={challenge.percentScoring?'Average completion':'Challenge points percentage'}/>
          {active&&<div className="social-rank-stats">
            <span>Today <strong>{row.today==null?'—':row.today+'%'}</strong></span>
            {row.tasks&&<><span><strong>{done}</strong> completed</span><span><strong>{row.tasks.length-(done??0)}</strong> left</span></>}
          </div>}
          {active&&<details className="social-task-details"><summary>Today’s tasks</summary><TaskBreakdown tasks={row.tasks}/></details>}
        </li>;
      })}
    </ol>
  </article>;
}

const sections=['Friends','Requests','Challenges','Leaderboard','Friend activity'] as const;
type Section=typeof sections[number];
export function FriendsChallenges({snapshot,openSettings,onSignIn}:{snapshot:Snapshot;openSettings:()=>void;onSignIn:()=>void}) {
  const day=snapshot.today;
  const {busy,message,error,run,setMessage}=useRequest();
  const [state,setState]=useState<SocialState>();
  const [section,setSection]=useState<Section>('Friends');
  const [query,setQuery]=useState('');
  const [found,setFound]=useState<string|null>();
  const [leaderboardId,setLeaderboardId]=useState('');

  async function reload(sync=false) {
    const latest=await loadSocial(day);
    setState(sync?await syncScores(snapshot,latest):latest);
  }
  useEffect(()=>{if(configured&&signedIn()) void run(()=>reload());},[]);
  function act(op:string,arg:Record<string,unknown>) {
    void run(async()=>{
      await rpc(op,{...arg,day});
      await reload(op==='join'||op==='create');
      if(op==='invite') setMessage('Challenge invite sent.');
      if(op==='request') {setFound(undefined);setQuery('');setMessage('Friend request sent.');}
    });
  }
  if(configured&&!signedIn()) return <section className="card social-page social-sign-in">
    <div className="social-person"><span className="social-card-icon"><LogIn size={18}/></span><h2>Find friends and start a challenge</h2></div>
    <AccountSetup close={onSignIn}/>
  </section>;
  if(!configured||(state&&!state.username)) {
    return <section className="card"><h2>Your social profile</h2>
      <p>{configured?'Set up your account and username in Settings to find friends and join challenges.':'The online service is still being set up.'}</p>
      {configured&&<button className="secondary" onClick={openSettings}>Open Settings</button>}
    </section>;
  }
  const friends=state?.friends.filter(friend=>friend.accepted)||[];
  const requests=state?.friends.filter(friend=>!friend.accepted)||[];
  const invitations=state?.challenges.filter(challenge=>!challenge.accepted)||[];
  const challenges=state?.challenges.filter(challenge=>challenge.accepted)||[];
  const selected=challenges.find(challenge=>challenge.id===leaderboardId);
  const activeCount=challenges.filter(challenge=>day<offset(challenge.start,challenge.duration)).length;

  return <div className="stack social-page">
    <Feedback error={error} message={message}/>
    <section className="card social-hero">
      <div className="card-heading"><div className="social-person"><Avatar name={state?.username||'Daymark'} photo={state?.avatar}/><h2>{state?.username?'@'+state.username:'Your social profile'}</h2></div>
        <button className="secondary" disabled={busy} onClick={()=>void run(()=>reload(true))}>{busy?'Updating…':'Refresh'}</button></div>
      {state&&<div className="social-tabs" role="group" aria-label="Friends & Challenges sections">
        {sections.map(item=><button key={item} type="button" aria-pressed={section===item} onClick={()=>setSection(item)}>
          {item}{item==='Requests'&&requests.filter(friend=>friend.incoming).length+invitations.length>0&&
            <span className="social-count">{requests.filter(friend=>friend.incoming).length+invitations.length}</span>}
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
        <h3>Challenge invites</h3>
        {invitations.map(challenge=><ChallengeCard key={challenge.id} challenge={challenge} friends={friends} today={day} busy={busy} act={act}/>)}
        {!invitations.length&&<p className="social-note">No pending challenge invites.</p>}
      </>}
      {section==='Challenges'&&<>
        <p className="social-note">During an active challenge, members can see each other’s task names, status, and progress.</p>
        <ChallengeForm busy={busy} act={act}/>
        <div className="social-memberships-header"><h3>Your challenges <span className="social-count">{challenges.length}</span></h3>
          <span className="social-note">{activeCount} active</span></div>
        {challenges.length?<div className="social-memberships">{challenges.map(challenge=><ChallengeCard key={challenge.id} challenge={challenge} friends={friends} today={day} busy={busy} act={act}/>)}</div>:
          <p className="social-note">Create a challenge or accept an invite to get started.</p>}
      </>}
      {section==='Leaderboard'&&<>
        {challenges.length>0&&<div className="social-leaderboard-picker">
          <span className="social-card-icon"><Trophy size={19}/></span>
          <label>Choose a challenge<select value={selected?.id??''} onChange={event=>setLeaderboardId(event.target.value)}>
            <option value="">Select a challenge</option>
            {challenges.map(challenge=><option key={challenge.id} value={challenge.id}>{challenge.title}{day>=offset(challenge.start,challenge.duration)?' (ended)':''}</option>)}
          </select></label>
        </div>}
        {selected&&<>
          <p className="social-note">{selected.percentScoring?'Ranked by average completion on days with scheduled tasks.':'Ranked by days with every scheduled task completed.'}</p>
          <Leaderboard key={selected.id} challenge={selected} today={day}/>
        </>}
        {!challenges.length&&<p className="social-note">Join or create a challenge to see its leaderboard.</p>}
      </>}
      {section==='Friend activity'&&<>
        {friends.map(friend=><details className="social-challenge" key={friend.id}>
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
  const [privacy,setPrivacy]=useState<Privacy>();
  const [avatar,setAvatar]=useState<string|null>(null);
  const [backup,setBackup]=useState<BackupStatus>('offline');
  useEffect(()=>watchBackup(setBackup),[]);
  const {busy,message,error,run,setMessage}=useRequest();
  const active=signedIn();
  useEffect(()=>{
    if(active) void run(async()=>{
      const state=await loadSocial(snapshot.today);
      setUsername(state.username);setPrivacy(state.privacy??undefined);setAvatar(state.avatar);
    });
  },[active]);
  function changePrivacy(patch:Partial<Privacy>) {
    if(!privacy) return;
    const next={...privacy,...patch};
    void run(async()=>{
      await rpc('privacy',next);
      setPrivacy(next);
      await syncScores(snapshot,await loadSocial(snapshot.today));
    });
  }
  return <section className="card social-panel">
    <div className="card-heading"><h2>Account & privacy</h2>{active&&<button className="secondary" disabled={busy} onClick={()=>{
      if(isGuest()&&!window.confirm('Signing out permanently ends access to this guest profile. Continue?')) return;
      void run(async()=>{await signOut();setUsername(null);setPrivacy(undefined);accountChanged();});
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
    {active&&privacy&&<div className="social-privacy">
      <h3>Share with accepted friends</h3>
      <label><input type="checkbox" checked={privacy.progress} disabled={busy} onChange={event=>changePrivacy({progress:event.target.checked})}/> Share today’s completion percentage</label>
      <label><input type="checkbox" checked={privacy.tasks} disabled={busy} onChange={event=>changePrivacy({tasks:event.target.checked})}/> Share today’s task names and completion status</label>
      <p className="social-note">Your choices above apply to friends outside your active challenges. Active challenge members can see each other’s task names, status, and progress.</p>
    </div>}
    <Feedback error={error} message={message}/>
  </section>;
}
