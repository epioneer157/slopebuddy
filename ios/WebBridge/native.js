// The iPhone app shares the prototype's screen components and style sheet.
// Commands here invoke native Core Location, storage, and the iOS share sheet.
window.slopeNative=(action,text,fields)=>window.webkit.messageHandlers.slope.postMessage({action,...(text===undefined?{}:{text}),...fields});
const nativeCommand=(action,text,fields)=>window.slopeNative(action,text,fields);

function nativeResortLookup(native) {
  const match=native?.resort;
  const matches=native?.candidates||[];
  const status=matches.length>1?'ambiguous':match?'matched':
    native?.status==='No ski resort matched this location.'?'none':'idle';
  return {
    result:{status,match,matches,coords:native?.location},
    locate:()=>nativeCommand('locate'),
    choose:resort=>nativeCommand('choose',resort.key||resort.name),
  };
}

function BuddyChecklist({members,selected,onChange}) {
  return h('div',{className:'buddy-checklist'},...members.map(member=>
    h('label',{key:member.id},h('input',{type:'checkbox',checked:selected.includes(member.id),
      onChange:event=>onChange(event.target.checked?[...selected,member.id]:selected.filter(id=>id!==member.id))}),
      h(BuddyAvatar,{name:member.name,photo:member.avatar||member.facebookPhoto}),h('span',null,member.name))));
}

function LiveSessionList({rooms,onJoin,eligible}) {
  if(!rooms.length)return null;
  return h('div',{className:'live-session-list'},h('h3',null,'Live buddy sessions'),
    ...rooms.map(room=>h('div',{className:'live-session-row',key:room.id},
      h('div',null,h('b',null,(room.inviter||room.host)+' · '+room.name),
        h('small',null,room.sharing.length?'Sharing now: '+room.sharing.join(', '):'Waiting for shared GPS')),
      room.joined?null:onJoin?h('button',{type:'button',disabled:!eligible(room),onClick:()=>onJoin(room.id)},'Join & share'):
        h('small',null,'Join from Start Session'))));
}

function NativeStartPicker({onStart,onClose,native}) {
  const [selected,setSelected]=React.useState([]);
  const members=native?.buddy?.roster?.members?.filter(person=>person.status==='accepted')||[];
  const rooms=native?.buddy?.roster?.liveSessions?.filter(room=>!room.joined)||[];
  const resort=native?.startResort;
  return h(BuddyMessageDialog,{title:'Start Session',onClose},
    members.length?h(React.Fragment,null,h('p',null,'Choose buddies to invite to live location sharing.'),
      h(BuddyChecklist,{members,selected,onChange:setSelected})):h('p',null,'No buddies to invite yet.'),
    h(LiveSessionList,{rooms,eligible:room=>sameSessionResort(room.resort,resort?.key||resort?.name),onJoin:room=>onStart([],room)}),
    h('div',{className:'buddy-picker-actions'},
      selected.length>0&&h('button',{type:'button',className:'hot',onClick:()=>onStart(selected)},'Start Session'),
      h('button',{type:'button',className:selected.length?'':'hot',onClick:()=>onStart([])},'Skip')));
}

function BuddyAvatar({name,photo}) {
  const [failed,setFailed]=React.useState(false);
  React.useEffect(()=>setFailed(false),[photo]);
  return photo&&!failed?h('img',{className:'buddy-avatar',src:photo,alt:'',referrerPolicy:'no-referrer',onError:()=>setFailed(true)}):
    h('span',{className:'buddy-avatar','aria-hidden':true},name.trim().split(/\s+/).slice(0,2).map(part=>part[0]||'').join('').toUpperCase());
}

function AddBuddySheet({buddy,name,onClose}) {
  const dialog=React.useRef(null);
  const [kind,setKind]=React.useState(null);
  React.useLayoutEffect(()=>{dialog.current.showModal()},[]);
  const buddyDisabled=!name.trim()||buddy.busy||!buddy.configured;
  function choose(type) {
    setKind(type);
    nativeCommand(type==='install'?'storeQR':'inviteQR');
  }
  const title=kind==='invite'?'Buddy Invite':kind==='install'?'App Invite':'Add buddies';
  const inviteButton=(symbol,label,action,disabled)=>h('button',{
    type:'button',className:'hot',disabled,'aria-label':(symbol==='qr'?'QR ':'Share ')+label,onClick:action
  },icon(symbol),h('span',null,label));
  return h('dialog',{ref:dialog,className:'buddy-picker'+(kind?'':' buddy-add-sheet'),'aria-label':title,onClose},
    h(CloseButton,{label:'Close '+title,className:'buddy-picker-close',onClick:()=>dialog.current.close()}),
    h('h2',null,title),
    !kind&&h('div',{className:'buddy-invite-grid'},
      inviteButton('qr','Buddy Invite',()=>choose('invite'),buddyDisabled),
      inviteButton('qr','App Invite',()=>choose('install'),false),
      inviteButton('share','Buddy Invite',()=>nativeCommand('inviteShare'),buddyDisabled),
      inviteButton('share','App Invite',()=>nativeCommand('storeShare'),false)),
    kind&&buddy.qrCode&&h('img',{className:'buddy-qr',src:'data:image/png;base64,'+buddy.qrCode,
      alt:kind==='install'?'SlopeBuddy App Store QR code':'SlopeBuddy buddy invitation QR code'}),
    kind==='invite'&&!buddy.qrCode&&buddy.busy&&h('p',{role:'status'},'Preparing invitation…'),
    (buddy.qrStatus||(kind==='invite'&&buddy.error))&&h('p',{role:'status'},buddy.qrStatus||buddy.error));
}

function canInviteBuddies(resort,recordingResort,room) {
  return !!resort&&(!recordingResort||sameSessionResort(resort,recordingResort))&&(!room||sameSessionResort(room.resort,resort));
}

function NativeBuddies({native,active,days=[],onMap,onReplay,onAchievements}) {
  const [adding,setAdding]=React.useState(false);
  const [previewID,setPreviewID]=React.useState(null);
  const [sending,setSending]=React.useState(null);
  const [,refreshCooldown]=React.useReducer(value=>value+1,0);
  const sawSessionBusy=React.useRef(false);
  const [avatars,setAvatars]=React.useState(()=>{
    try{return JSON.parse(localStorage.getItem('slope.buddyAvatars'))||{}}catch{return {}}
  });
  const buddy=native?.buddy||{};
  React.useEffect(()=>{
    if(adding&&buddy.openInvitation){
      nativeCommand('dismissQR');
      setAdding(false);
    }
  },[adding,buddy.openInvitation]);
  const name=native?.profile?.name||buddy.roster?.name||'';
  const nearby=new Set(buddy.roster?.nearby||[]);
  const resort=native?.inviteResort?.key||native?.inviteResort?.name;
  const activeResort=native?.session?.match?.key||native?.session?.match?.name;
  const rooms=buddy.roster?.liveSessions||[];
  const room=rooms.find(item=>item.id===buddy.selectedGroup&&item.joined);
  const canInvite=canInviteBuddies(resort,activeResort,room);
  const selfID=buddy.roster?.selfID;
  const participants=room?.participants||[];
  const sessionMembers=new Map(participants.map(person=>[person.id,person]));
  const sessionBuddies=participants.filter(person=>person.joined).sort((left,right)=>
    Number(right.id===selfID)-Number(left.id===selfID)||left.name.localeCompare(right.name));
  // A generated QR is a one-time invitation token, not a buddy. Only show
  // actual accepted friendships, including offline buddies and live-session invites.
  const members=(buddy.roster?.members||[]).filter(member=>member.status==='accepted').sort((left,right)=>
    Number(sessionMembers.has(right.id))-Number(sessionMembers.has(left.id))||
    Number(nearby.has(right.id))-Number(nearby.has(left.id))||
    left.name.localeCompare(right.name));
  const accepted=members;
  const directInvites=buddy.roster?.sessionBuddyInvites;
  const invitesByPerson=new Map((directInvites||[]).map(invite=>[invite.personID,invite]));
  const pendingOutside=(directInvites||[]).filter(invite=>!sessionMembers.get(invite.personID)?.joined&&invite.direction==='outgoing');
  const hasIncomingSession=rooms.some(item=>!item.joined);
  const incomingInviters=new Set(rooms.filter(item=>!item.joined).map(item=>item.inviterID).filter(Boolean));
  const outsideSession=members.filter(member=>!sessionMembers.get(member.id)?.joined);
  const photo=member=>member.avatar||member.facebookPhoto||null;
  const avatar=member=>avatars[member.id]?avatars[member.id].photo:photo(member);
  const now=Date.now();
  const resendAt=person=>Number.isFinite(person?.invitedAt)?person.invitedAt+60000:Infinity;
  const nextDeadline=Math.min(...participants.filter(person=>!person.joined)
    .map(resendAt).filter(deadline=>deadline>now));
  React.useEffect(()=>{
    if(!Number.isFinite(nextDeadline))return;
    const timer=setTimeout(refreshCooldown,Math.max(0,nextDeadline-Date.now()));
    return()=>clearTimeout(timer);
  },[nextDeadline]);
  React.useEffect(()=>{
    if(!sending)return;
    const timer=setTimeout(()=>setSending(null),14000);
    return()=>clearTimeout(timer);
  },[sending]);
  React.useEffect(()=>{
    if(!sending)return;
    if(buddy.sessionBusy)sawSessionBusy.current=true;
    const person=sessionMembers.get(sending.id);
    if(person?.joined||(person&&!sending.retry)||(person?.invitedAt!==sending.invitedAt&&person?.invitedAt)||
      (sawSessionBusy.current&&!buddy.sessionBusy))setSending(null);
  },[sending,buddy.sessionBusy,room]);
  function sendInvite(member,retry) {
    sawSessionBusy.current=false;
    setSending({id:member.id,retry,invitedAt:sessionMembers.get(member.id)?.invitedAt});
    nativeCommand('sendSessionInvites',undefined,{invitees:[member.id]});
  }
  function buddyBadge(name,source,id,atResort=null) {
    return h('span',{className:'buddy-avatar-wrap'},h(BuddyAvatar,{name,photo:source}),
      (atResort??(id===selfID?!!resort:nearby.has(id)))&&h('span',{className:'buddy-resort-dot','aria-label':'Online',role:'img'}));
  }
  React.useEffect(()=>{
    if(!buddy.roster)return;
    setAvatars(previous=>{
      const next=Object.fromEntries(accepted.map(member=>[member.id,previous[member.id]||{photo:photo(member)}]));
      const value=JSON.stringify(next);
      if(value===JSON.stringify(previous))return previous;
      return next;
    });
  },[buddy.roster]);
  React.useEffect(()=>{
    try{localStorage.setItem('slope.buddyAvatars',JSON.stringify(avatars))}catch{}
  },[avatars]);
  const changed=!adding&&accepted.find(member=>{
    const saved=avatars[member.id],latest=photo(member);
    return saved&&saved.photo!==latest&&saved.ignored!==latest;
  });
  function reviewAvatar(update) {
    const latest=photo(changed);
    setAvatars(previous=>({...previous,[changed.id]:update?
      {photo:latest}:{...previous[changed.id],ignored:latest}}));
  }
  const empty=!room&&!sending&&!members.length&&!hasIncomingSession&&!buddy.pendingCode&&!(directInvites||[]).length;
  return h('div',{className:'native-buddies'+(empty?' buddies-empty-screen':'')},
    !empty&&title('Buddies'),
    h('button',{type:'button',className:'buddy-add-circle','aria-label':'Add buddies',onClick:()=>{nativeCommand('dismissQR');setAdding(true)}},icon('plus')),
    (room||sending)&&h('section',{className:'panel buddy-session-panel','aria-label':'People in session'},
      h('h3',{className:'buddy-session-tag'},'In Session'),
      h('ul',{className:'buddy-invite-list buddy-group buddy-cards'},...(room?sessionBuddies:[{id:selfID,name}]).map(person=>{
        const own=person.id===selfID;
        const member=members.find(item=>item.id===person.id);
        const image=own?native?.profile?.photo:person.avatar||(member&&avatar(member));
        const status=own?buddy.roster?.safety:person.safety;
        const invite=invitesByPerson.get(person.id);
        const canAdd=!own&&!member&&room&&Array.isArray(directInvites);
        return h('li',{key:person.id||'self',className:'panel buddy-card buddy-session-member'},
          h('button',{type:'button',className:'buddy-session-identity',onClick:()=>setPreviewID(person.id||'self'),
            'aria-label':'View '+person.name+'’s avatar and status'},
            buddyBadge(person.name,image,person.id,own?!buddy.waitingForResort:!!person.atResort),
            h('span',{className:'buddy-arrival-identity'},h('b',null,person.name),
              room&&(own?buddy.waitingForResort:!person.atResort)&&h('small',null,'Waiting to arrive'),
              canAdd&&h('small',{className:'session-buddy-label'},'Session member'))),
          h(BuddyCardStatus,{status}),
          canAdd&&h('div',{className:'buddy-card-actions session-friend-actions'},
            invite?.direction==='outgoing'?h('span',{className:'session-friend-pending',role:'status'},'Buddy invite sent'):
            h('button',{type:'button',className:'hot',disabled:buddy.busy,
              onClick:()=>invite?.direction==='incoming'?nativeCommand('session-buddy-accept',invite.id):nativeCommand('session-buddy-invite',person.id)},
              invite?.direction==='incoming'?'Accept Buddy':'Add Buddy')),
          own&&h('div',{className:'buddy-session-actions'},
            room&&h(BuddyVisibilityButton,{buddy}),
            h(CloseButton,{label:'Leave buddy session',disabled:!room||buddy.sessionBusy,
              onClick:()=>nativeCommand('leaveBuddySession',room.id)})));
      }))),
    native?.plusPreview&&h(PlusExperience.Leaderboard,{native,days,onMap,onReplay}),
    native?.plusPreview&&h('button',{className:'achievement-launch','data-feature-tier':'plus',onClick:onAchievements},h('span',{className:'achievement-launch-art','aria-hidden':true}),h('b',null,'Achievements'),h(PlusExperience.Badge),icon('next')),
    previewID&&h(BuddyCardPreview,{person:sessionBuddies.find(person=>person.id===previewID)||
      (previewID===selfID||previewID==='self'?{id:selfID,name}:members.find(person=>person.id===previewID)),
      key:previewID,selfID,online:nearby,buddy,room,
      pendingInvite:sessionMembers.has(previewID)&&!sessionMembers.get(previewID)?.joined,
      canDelete:members.some(member=>member.id===previewID),
      photo:person=>person.id===selfID?native?.profile?.photo:
        person.joined&&(person.avatar||person.facebookPhoto)||avatar(members.find(member=>member.id===person.id)||person),
      onClose:()=>setPreviewID(null)}),
    pendingOutside.length>0&&h('section',{className:'panel session-friend-pending-list'},h('h3',null,'Pending buddy invites'),
      ...pendingOutside.map(invite=>h('div',{key:invite.id,className:'line'},h('span',null,invite.name,' · Invite sent'),
        h('button',{type:'button',disabled:buddy.busy,onClick:()=>nativeCommand('session-buddy-cancel',invite.id)},'Cancel')))),
    outsideSession.length?h('ul',{className:'buddy-group buddy-cards'},...outsideSession.map(member=>{
      const participant=sessionMembers.get(member.id);
      const pending=!!participant&&!participant.joined;
      const retry=pending&&resendAt(participant)<=now;
      const working=sending?.id===member.id;
      return h('li',{key:member.id,className:'panel buddy-card'},
        h('button',{type:'button',className:'buddy-session-identity',
          'aria-label':'View '+member.name+'’s avatar and status',onClick:()=>setPreviewID(member.id)},
          buddyBadge(member.name,avatar(member),member.id),h('b',null,member.name)),
        h('div',{className:'buddy-card-actions'},
          pending&&h('strong',{className:'buddy-invited-label'},'Invited'),
          working&&h('span',{role:'status'},'Sending…'),
          !working&&canInvite&&!incomingInviters.has(member.id)&&member.status==='accepted'&&(!pending||retry)&&
            h('button',{type:'button',className:'hot',disabled:!!sending||buddy.sessionBusy,
              onClick:()=>sendInvite(member,retry)},retry?'Re-Invite':'Invite')));
    })):empty&&h('section',{className:'buddy-empty-state'},
      h('img',{src:'buddy-empty.webp',alt:'A lonely skier resting his chin on his glove beside a snowy tree',width:817,height:900}),
      h('h2',null,'No buddies yet'),
      h('p',null,'Add a buddy to hit the slopes together.')),
    !adding&&(buddy.error||buddy.qrStatus)&&h('p',{role:'status'},buddy.error||buddy.qrStatus),
    changed&&h(BuddyMessageDialog,{key:changed.id,title:'Update '+changed.name+'’s avatar?',onClose:()=>reviewAvatar(false)},
      h('div',{className:'buddy-avatar-preview'},h(BuddyAvatar,{name:changed.name,photo:photo(changed)})),
      h('div',{className:'buddy-picker-actions'},
        h('button',{className:'hot',onClick:()=>reviewAvatar(true)},'Update avatar'),
        h('button',{onClick:()=>reviewAvatar(false)},'Keep current'))),
    adding&&h(AddBuddySheet,{buddy,name,onClose:()=>{nativeCommand('dismissQR');setAdding(false)}}));
}

function BuddyCardStatus({status}) {
  if(status!=='hurt'&&status!=='emergency')return null;
  return h('span',{className:'buddy-card-status '+status},icon('alert'),buddySafetyLabels[status]);
}

function BuddyCardPreview({person,selfID,online,buddy,room,photo,onClose,canDelete,pendingInvite}) {
  const [confirmDelete,setConfirmDelete]=React.useState(false);
  if(!person)return null;
  const own=person.id===selfID;
  const reported=own?buddy.roster?.safety:person.safety;
  const status=Object.hasOwn(buddySafetyLabels,reported)?reported:'ok';
  const inRoom=room?.participants?.some(p=>p.id===person.id&&p.joined);
  const direct=buddy.roster?.sessionBuddyInvites?.find(i=>i.personID===person.id);
  const canAdd=!own&&!canDelete&&inRoom&&Array.isArray(buddy.roster?.sessionBuddyInvites);
  return h(BuddyMessageDialog,{title:person.name,onClose,severity:status},
    h('div',{className:'buddy-card-preview'},
      h(BuddyAvatar,{name:person.name,photo:photo(person)}),
      !own&&h('p',{className:'buddy-preview-status '+(person.joined?status:'')},
        person.joined&&status!=='ok'&&icon('alert'),
        person.joined?buddySafetyLabels[status]:(pendingInvite||person.status!=='accepted')?'Invited':online.has(person.id)?'Online':'Offline')),
    canAdd&&(direct?.direction==='outgoing'?
      h('button',{type:'button',className:'full',disabled:buddy.busy,onClick:()=>nativeCommand('session-buddy-cancel',direct.id)},'Cancel Buddy Invite'):
      h('button',{type:'button',className:'hot full',disabled:buddy.busy,onClick:()=>direct?.direction==='incoming'?nativeCommand('session-buddy-accept',direct.id):nativeCommand('session-buddy-invite',person.id)},direct?.direction==='incoming'?'Accept Buddy':'Add Buddy')),
    own&&h(BuddySafetyControls,{buddy,heading:false}),
    !own&&status!=='ok'&&person.incident&&(person.foundBy?
      h('p',{role:'status'},person.foundBy+' found '+person.name+'. Help is on the way.'):
      h('button',{type:'button',className:'hot full',disabled:buddy.busy,
        onClick:()=>nativeCommand('buddyFound',person.id,{incident:person.incident})},'I found you. Help is on the way.')),
    !own&&canDelete&&(confirmDelete&&!inRoom?h('div',{className:'buddy-delete-confirm'},
      h('p',null,'Remove '+person.name+' from your buddies? You can invite them again later.'),
      h('div',{className:'buddy-picker-actions'},
        h('button',{type:'button',onClick:()=>setConfirmDelete(false)},'Cancel'),
        h('button',{type:'button',className:'buddy-delete-button',disabled:buddy.busy,onClick:()=>{
          nativeCommand('remove',person.id);
          onClose();
        }},'Remove Buddy'))):
      h('button',{type:'button',className:'buddy-delete-button full',disabled:buddy.busy,onClick:()=>{if(inRoom){nativeCommand('remove',person.id);onClose()}else setConfirmDelete(true)}},'Remove Buddy')),
    buddy.error&&h('p',{role:'status'},buddy.error));
}

// Preserve the reviewed buddy portrait when one exists; otherwise use
// SlopeBuddy's snowball artwork rather than a generic initials-only toast.
function buddyToastIdentity(name,photo,status='ok') {
  return photo?h(BuddyAvatar,{name,photo}):h(SnowballMascot,{status});
}

// The same single, top-of-screen card is used on every tab, including Buddies.
function InvitationToasterCard({name,photo,message,actionLabel='Accept Invite',disabled,onAccept,onClose,closeLabel}) {
  return h('div',{className:'feedback-card invite-toaster-card'},
    buddyToastIdentity(name,photo),h('p',{role:'status'},message),
    h('button',{type:'button',className:'hot invite-toaster-accept',disabled,onClick:onAccept},actionLabel),
    h(CloseButton,{label:closeLabel,className:'feedback-close',disabled,onClick:onClose}));
}

function BuddyInviteToast({native,onBuddies,onProfile}) {
  const buddy=native?.buddy||{};
  const [dismissed,setDismissed]=React.useState([]);
  // Dismissal on other tabs is temporary. Visiting Buddies reveals pending invites
  // in this same toaster, rather than a second invitation panel.
  React.useEffect(()=>{if(onBuddies)setDismissed([])},[onBuddies]);
  const keyFor=item=>item.id+':'+(item.invitedAt||0);
  const room=buddy.roster?.liveSessions?.find(item=>!item.joined&&!dismissed.includes(keyFor(item)));
  const friendKey='friend:'+buddy.pendingCode;
  const friend=buddy.pendingCode&&(!buddy.joinOnOpen||!buddy.busy)&&!dismissed.includes(friendKey);
  const direct=buddy.roster?.sessionBuddyInvites?.find(item=>item.direction==='incoming'&&!dismissed.includes('session-friend:'+item.id));
  const muted=!onBuddies&&native?.profile?.silenceInvitesOffSlopes&&
    (!(native.inviteResort||native.startResort)||window.SlopeInternal?.active(native));
  if(!friend&&((!room&&!direct)||muted))return null;
  const dismiss=key=>setDismissed(previous=>[...previous,key]);
  let card,key;
  if(friend){
    key=friendKey;
    const name=buddy.inviter||'';
    const hasName=!!(native?.profile?.name||buddy.roster?.name||'').trim();
    const verified=!!name;
    card={name,photo:buddy.inviterAvatar||buddy.inviterFacebookPhoto,
      message:verified?name+' invited you to be Buddies in SlopeBuddy.':
        !hasName?'Add your name to open your Buddy Invite.':buddy.error||'Open your Buddy Invite.',
      actionLabel:verified?'Accept Invite':hasName?(buddy.error?'Try Again':'Open Invite'):'Add Name',
      disabled:!!buddy.busy,
      onAccept:()=>verified?nativeCommand('accept'):hasName?
        nativeCommand('join',buddy.pendingCode,{direct:buddy.joinOnOpen}):onProfile?.(),
      onClose:()=>onBuddies?nativeCommand('decline'):dismiss(key),
      closeLabel:onBuddies?'Decline buddy invitation':'Dismiss invitation message'};
  }else if(direct){
    key='session-friend:'+direct.id;
    card={name:direct.name,photo:direct.avatar,message:direct.name+' invited you to be Buddies in SlopeBuddy.',
      actionLabel:'Accept Invite',disabled:!!buddy.busy,
      onAccept:()=>nativeCommand('session-buddy-accept',direct.id),
      onClose:()=>onBuddies?nativeCommand('session-buddy-decline',direct.id):dismiss(key),
      closeLabel:onBuddies?'Decline buddy invitation':'Dismiss invitation message'};
  }else{
    key=keyFor(room);
    const inviter=buddy.roster?.members?.find(member=>member.id===room.inviterID);
    const name=room.inviter||room.host;
    card={name,photo:inviter?.avatar||inviter?.facebookPhoto,
      message:name+' invited you to a session at '+room.name+'.',
      disabled:!!buddy.sessionBusy,
      onAccept:()=>nativeCommand('acceptSessionInvite',room.id),
      onClose:()=>onBuddies?nativeCommand('removeSessionInvite',room.id,{id:buddy.roster?.selfID}):dismiss(key),
      closeLabel:onBuddies?'Decline session invitation':'Dismiss invitation message'};
  }
  return h('div',{className:'feedback-stack session-invite-toast',key},h(InvitationToasterCard,card));
}

function BuddyVisibilityButton({buddy}) {
  const shown=!!buddy.sharing;
  const label=shown?(buddy.waitingForResort?'Cancel automatic location sharing':'Hide my location'):'Show my location';
  return h('button',{type:'button',className:'buddy-visibility-button','aria-label':label,title:label,
    disabled:!buddy.selectedGroup||buddy.sessionBusy,
    onClick:()=>nativeCommand('sharing',shown?'no':'yes')},icon(shown?'eye':'eyeOff'));
}

function ActiveRunBuddies({native,onClose}) {
  const buddy=native?.buddy||{};
  return h(BuddyMessageDialog,{title:'My Status',onClose,severity:buddy.roster?.safety},
    h(BuddySafetyControls,{buddy,heading:false}));
}

function BuddyAlertIcon({severity}) {
  return h('span',{className:'buddy-alert-icon '+severity,'aria-hidden':true},h(SnowballMascot,{status:severity}));
}

function assistancePhoto(buddy,person) {
  const member=buddy?.roster?.members?.find(m=>m.id===person?.id);
  return person?.avatar||person?.facebookPhoto||member?.avatar||member?.facebookPhoto;
}

// Keep the alert available even after the transient toast has been opened.
function currentAssistance(buddy) {
  const receipt=buddy?.roster?.receipt;
  const alerts=buddy?.roster?.safetyAlerts||[];
  return alerts.find(a=>a.status==='emergency')||(receipt?{...receipt,kind:'receipt'}:alerts.find(a=>a.status==='hurt'));
}
function MapAssistanceButton({buddy}) {
  const item=currentAssistance(buddy);
  return item&&h('button',{type:'button',className:'map-assistance-button '+(item.status==='emergency'?'emergency':''),'aria-label':'Open buddy alert',
    onClick:()=>window.dispatchEvent(new Event('slope-open-assistance'))},icon('alert'));
}
function BuddySafetyAlert({buddy,onOpenSession,sessionVisible}) {
  const [dismissed,setDismissed]=React.useState({});
  const [opened,setOpened]=React.useState(null);
  const receipt=buddy?.roster?.receipt;
  const alerts=(buddy?.roster?.safetyAlerts||[]).filter(item=>
    item.status==='emergency'||item.status==='hurt');
  const emergency=alerts.find(item=>item.status==='emergency'&&!dismissed[item.incident]);
  const hurt=alerts.find(item=>item.status==='hurt'&&!dismissed[item.incident]);
  const group=buddy?.roster?.liveSessions?.find(room=>room.joined&&room.id===buddy.selectedGroup);
  const observed=(group?.participants||[]).find(person=>person.id!==buddy.roster.selfID&&person.joined&&person.incident&&person.foundBy&&!dismissed['found:'+person.incident]);
  const active=currentAssistance(buddy);
  const current=opened==='receipt'?receipt:alerts.find(a=>a.incident===opened);
  const mark=incident=>setDismissed(previous=>({...previous,[incident]:true}));
  const open=(item,kind)=>{onOpenSession?.();setOpened(kind==='receipt'?'receipt':item.incident);mark(item.incident)};
  const close=()=>setOpened(null);
  React.useEffect(()=>{
    const show=()=>{if(active)open(active,active.kind)};
    window.addEventListener('slope-open-assistance',show);
    return()=>window.removeEventListener('slope-open-assistance',show);
  },[active?.incident,active?.kind,onOpenSession]);
  const photo=item=>assistancePhoto(buddy,item);
  const warning=hurt&&h('div',{className:'feedback-stack buddy-safety-alert',key:hurt.incident},
    h('div',{className:'feedback-card buddy-warning-card',role:'alert'},
      h('button',{type:'button',className:'buddy-alert-link',onClick:()=>open(hurt)},
        buddyToastIdentity(hurt.name,photo(hurt),'hurt'),h('span',null,hurt.name+' reported they’re hurt.')),
      h(CloseButton,{label:'Dismiss warning',className:'feedback-close',onClick:()=>mark(hurt.incident)})));
  const foundToast=receipt&&!dismissed[receipt.incident]&&h('div',{className:'feedback-stack buddy-safety-alert',key:receipt.incident},
    h('div',{className:'feedback-card',role:'status'},
      h('button',{type:'button',className:'buddy-alert-link',onClick:()=>open(receipt,'receipt')},
        buddyToastIdentity(receipt.name,photo(receipt)),h('span',null,receipt.name+' found you. Help is on the way.')),
      h(CloseButton,{label:'Dismiss message',className:'feedback-close',onClick:()=>mark(receipt.incident)})));
  const observedToast=observed&&h('div',{className:'feedback-stack buddy-safety-alert',key:'found:'+observed.incident},
    h('div',{className:'feedback-card',role:'status'},
      buddyToastIdentity(observed.name,photo(observed)),
      h('p',null,observed.foundBy+' found '+observed.name+'. Help is on the way.'),
      h(CloseButton,{label:'Dismiss message',className:'feedback-close',onClick:()=>mark('found:'+observed.incident)})));
  const urgent=emergency&&!current&&h(BuddyMessageDialog,{key:emergency.incident,title:'Emergency',severity:'emergency',urgent:true,person:{name:emergency.name,photo:photo(emergency)},onClose:()=>mark(emergency.incident)},
    h('div',{className:'buddy-emergency-content'},
      h('p',{className:'buddy-emergency-name'},emergency.name),h('p',null,'has reported an emergency.'),
      h('p',{className:'buddy-emergency-guidance'},'Contact ski patrol or call 911 if immediate assistance is needed.'),
      h('button',{type:'button',className:'full buddy-emergency-dismiss',onClick:()=>open(emergency)},'Open Session'),
      h('button',{type:'button',className:'full buddy-emergency-dismiss',onClick:()=>mark(emergency.incident)},'Dismiss Alert')));
  const detail=current&&(opened==='receipt'?h(FoundYouConfirmation,{key:current.incident,name:current.name,photo:photo(current),onOkay:()=>{nativeCommand('buddyDismiss',current.incident);close()},busy:buddy.busy,error:buddy.error}):
    h(BuddyMessageDialog,{key:current.incident,title:current.status==='emergency'?'Emergency':'Buddy needs help',severity:current.status,person:{name:current.name,photo:photo(current)},onClose:close},
      h('p',null,current.name+(current.status==='emergency'?' has reported an emergency.':' reported they’re hurt.')),
      h('p',null,'Contact ski patrol or call 911 if immediate assistance is needed.'),
      h('button',{className:'hot full',disabled:buddy.busy,onClick:()=>{nativeCommand('buddyFound',current.id,{incident:current.incident});close()}},'Send Found You')));
  return h(React.Fragment,null,!current&&!emergency&&(foundToast||warning||observedToast),urgent,detail,
    active&&sessionVisible&&h('button',{type:'button',className:'session-assistance-button '+(active.status==='emergency'?'emergency':''),'aria-label':'Open buddy alert',onClick:()=>open(active,active.kind)},icon('alert')));
}

function sessionBuddySkiers(native, match=native?.session?.match||native?.resort) {
  if(window.SlopeInternal?.active(native))return [];
  const buddy=native?.buddy;
  const room=buddy?.roster?.liveSessions?.find(item=>item.id===buddy.selectedGroup&&item.joined);
  return room&&sameSessionResort(room.resort,match?.key||match?.name)?buddy.roster?.skiers||[]:[];
}

function liveMapPeople(native) {
  const buddy=native?.buddy;
  const own=native?.location;
  return [
    ...(liveBuddyFix(own)&&own.accuracy<=45?[{id:'self',own:true,location:own,
      name:native?.profile?.name||buddy?.roster?.name||'You',safety:buddy?.roster?.safety}]:[]),
    ...sessionBuddySkiers(native).filter(person=>liveBuddyFix(person.location)),
  ].filter(person=>Number.isFinite(person.location.latitude)&&Number.isFinite(person.location.longitude));
}

function LiveTerrainRuns({native,day,match=day.match,active=true,fitResortOnly=false,runs,focusRun,showBuddies,onBuddyVisibilityChange,onOwn,onBuddy}) {
  const people=active?liveMapPeople(native):[];
  const coordinate=people.find(person=>person.own)?.location;
  const features=fitResortOnly?[]:[...runs.flatMap(run=>run.segments.flat()),...people.map(person=>person.location)];
  return h('figure',{className:'trail-map'},
    h(MapViewer,{label:match.name+' terrain map',rotatable:true,aspect:1.5,
      controls:active&&h(MapBuddyToggle,{buddy:native?.buddy,enabled:showBuddies,onClick:()=>onBuddyVisibilityChange(!showBuddies)})},
      h(NativeTerrainImage,{match,coordinate,runs,features,focusRun,people:active&&showBuddies?people:null,onOwn,onBuddy})),
    h(NativeTerrainCredit,{}));
}

function MapBuddyToggle({enabled,onClick,buddy}) {
  return h(React.Fragment,null,h(MapAssistanceButton,{buddy}),h('button',{type:'button',className:'map-buddy-toggle','aria-label':'Buddies','aria-pressed':enabled,onClick},icon('buddies')));
}

function MapBuddyPin({person,x,y,onClick}) {
  const status=person.safety==='hurt'||person.safety==='emergency'?person.safety:person.own?'own':'ok';
  const props={className:'map-buddy-pin '+status,style:{left:x+'%',top:y+'%'}};
  const tag=h('span',null,person.name);
  return onClick?h('button',{...props,type:'button',onClick},tag):h('div',props,tag);
}


const buddySafetyLabels={ok:'I’m okay',hurt:'I’m hurt',emergency:'Emergency'};

function BuddySafetyControls({buddy,heading=true}) {
  const status=buddy.roster?.safety||'ok';
  const unavailable=!buddy.selectedGroup;
  return h('div',{className:'buddy-safety-controls'},
    heading&&h('h3',null,'My Status'),
    h('div',{className:'buddy-safety-options',role:'group','aria-label':'My status'},
      ...Object.entries(buddySafetyLabels).map(([key,label])=>h('button',{key,
        className:'buddy-safety-option '+key,'aria-pressed':status===key,disabled:unavailable||buddy.busy,
        onClick:()=>nativeCommand('buddySafety',key)},label))),
    unavailable&&h('p',{role:'status'},'Select a ski group to share your status.'),
    h('p',null,'Status alerts your ski group. In an emergency, contact ski patrol or call 911.'));
}

function BuddyMessageDialog({title,onClose,children,severity,urgent=false,person}) {
  const dialog=React.useRef(null);
  const titleID=React.useId();
  const emergency=severity==='emergency';
  const warning=severity==='hurt';
  React.useLayoutEffect(()=>{dialog.current.showModal()},[]);
  return h('dialog',{className:'buddy-picker buddy-message-dialog toast-dialog'+
      (emergency?' buddy-emergency-dialog':warning?' buddy-warning-dialog':'')+
      (urgent?' buddy-emergency-incoming':''),ref:dialog,'aria-labelledby':titleID,
    role:urgent?'alertdialog':undefined,onClose,onCancel:onClose?undefined:event=>event.preventDefault()},
    onClose&&h(CloseButton,{className:'buddy-picker-close',label:urgent?'Dismiss emergency alert':'Close message',onClick:()=>dialog.current.close()}),
    h('div',{className:'toast-dialog-heading'},
      person?h(BuddyAvatar,{name:person.name,photo:person.photo}):emergency||warning?h(BuddyAlertIcon,{severity}):h(SnowballMascot),h('h2',{id:titleID},title)),children);
}

function FoundYouConfirmation({name,foundMember,photo,foundPhoto,onOkay,busy,error}) {
  return h(BuddyMessageDialog,{title:'Found You',person:{name:foundMember||name,photo:foundMember?foundPhoto:photo}},
    h('p',null,name+' found '+(foundMember||'you')+'. Help is on the way.'),
    h('button',{className:'hot full',disabled:busy,onClick:onOkay},'OK'),
    error&&h('p',{role:'status'},error));
}

function BuddyReceipt({buddy}) {
  const {incident,name}=buddy.roster.receipt;
  return h(FoundYouConfirmation,{name,photo:assistancePhoto(buddy,buddy.roster.receipt),onOkay:()=>nativeCommand('buddyDismiss',incident),busy:buddy.busy,error:buddy.error});
}

function BuddyFoundPrompt({member,buddy,onClose}) {
  const current=buddy.roster?.skiers?.find(skier=>skier.id===member.id&&skier.incident===member.incident);
  if(current?.foundBy)return h(FoundYouConfirmation,{name:current.foundBy,foundMember:member.name,foundPhoto:assistancePhoto(buddy,member),onOkay:onClose});
  return h(BuddyMessageDialog,{title:'Found You',onClose,severity:current?.safety||member.safety},
    h('p',null,'Send '+member.name+' a message that you found them and help is on the way.'),
    h('button',{className:'hot full',disabled:!current||buddy.busy,
      onClick:()=>nativeCommand('buddyFound',member.id,{incident:member.incident})},'Send Found You'),
    buddy.error&&h('p',{role:'status'},buddy.error));
}

function liveBuddyFix(location) {
  return Number.isFinite(location?.time)&&Date.now()-location.time<=90000;
}

function placeBuddyCards(members,width,height) {
  const cardWidth=112;
  const priority={emergency:0,hurt:1,ok:2};
  const reserved=[{x:width-56,y:0,width:56,height:56}];
  const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*
    Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
  return [...members].sort((a,b)=>(priority[a.safety]??2)-(priority[b.safety]??2)).map(member=>{
    const x=member.x/400*width,y=member.y/266.667*height;
    const cardHeight=member.incident?92:57;
    const options=[];
    for(const left of [x+10,x-cardWidth-10]){
      for(const top of [y+8,y-cardHeight-8,y-cardHeight/2]){
        const rect={x:clamp(left,2,width-cardWidth-2),y:clamp(top,2,height-cardHeight-2),
          width:cardWidth,height:cardHeight};
        const score=reserved.reduce((sum,other)=>sum+overlap(rect,other),0)*10+
          Math.abs(left-rect.x)+Math.abs(top-rect.y);
        options.push({rect,score});
      }
    }
    const {rect}=options.reduce((best,option)=>option.score<best.score?option:best);
    reserved.push(rect);
    return {...member,cardX:rect.x-x,cardY:rect.y-y};
  });
}

function BuddyPin({member,ownLocation,onFound,busy}) {
  const {x,y,name,location,incident,foundBy,cardX,cardY}=member;
  const status=Object.hasOwn(buddySafetyLabels,member.safety)?member.safety:'ok';
  const fresh=liveBuddyFix(location);
  const mph=fresh&&Number.isFinite(location.speed)?Math.round(location.speed*2.23694)+' mph':'— mph';
  const difference=fresh&&liveBuddyFix(ownLocation)&&Number.isFinite(location.elevation)&&Number.isFinite(ownLocation.elevation)?
    Math.round((location.elevation-ownLocation.elevation)*3.28084):null;
  const delta=difference===null?'— ft':(difference>0?'+':difference<0?'−':'')+Math.abs(difference)+' ft';
  const statusLabel={ok:'Okay',hurt:'Hurt',emergency:'Emergency'}[status];
  return h('div',{className:'buddy-map-pin '+status,style:{left:x/4+'%',top:y/266.667*100+'%'}},
    h('span',{className:'buddy-pin-dot','aria-hidden':true}),
    h('div',{className:'buddy-pin-card',style:{left:cardX,top:cardY}},
      h('b',{title:name},name),h('span',{className:'buddy-pin-status'},statusLabel+(fresh?'':' · Last seen')),
      h('span',{className:'buddy-pin-metrics'},mph+' · '+delta),
      foundBy?h('span',null,'Found by '+foundBy):
        status!=='ok'&&incident&&h('button',{type:'button',disabled:busy,'aria-label':'Found You · '+name,
          onClick:()=>onFound(member)},'Found You')));
}

function NativeProfile({native}) {
  const profile=native?.profile||{};
  const [name,setName]=React.useState('');
  const [photoSources,setPhotoSources]=React.useState(false);
  React.useEffect(()=>{setName(profile.name||'')},[profile.name]);
  function save(event) {
    event.preventDefault();
    nativeCommand('profileSave',name.trim(),{facebookPhoto:profile.facebookPhoto||''});
  }
  function closeSources() {
    setPhotoSources(false);
  }
  return h('div',null,title('Profile'),
    native?.plusPreview&&h('p',{className:'plus-test-legend'},h(PlusExperience.Badge),' Premium features are marked PLUS. Everything is unlocked for testing.'),
    h('form',{className:'panel preferences native-profile-card',onSubmit:save},
      h('div',{className:'profile-avatar-editor'},
        h(BuddyAvatar,{name:name||' ',photo:profile.photo||profile.facebookPhoto}),
        h('button',{type:'button',className:'profile-camera',onClick:()=>setPhotoSources(true)},icon('camera'),'Change Picture')),
      h('label',{className:'buddy-native-field'},'My name',h('input',{value:name,required:true,maxLength:40,onChange:e=>setName(e.target.value)})),
      h('button',{type:'submit',className:'hot full',disabled:!name.trim()},'Save profile')),
    h('section',{className:'panel native-profile-card profile-avatar-panel'},
      h('h3',null,'Profile Avatars'),
      !native?.plusPreview&&h('button',{type:'button',className:'hot full',onClick:()=>nativeCommand('profileHeadshots')},'Choose or Buy Avatars')),
    h('section',{className:'panel profile-invite-preferences'},
      h('button',{type:'button',role:'switch','aria-checked':!!profile.silenceInvitesOffSlopes,
        className:'profile-invite-switch',
        onClick:()=>nativeCommand('silenceInvitesOffSlopes',undefined,{enabled:!profile.silenceInvitesOffSlopes})},
        h('span',null,'Silence invites when not at the slopes.'),
        h('span',{className:'profile-switch-track','aria-hidden':true}))),
    window.SlopeInternal?.ProfileTool&&h(window.SlopeInternal.ProfileTool,{native}),
    photoSources&&h(BuddyMessageDialog,{title:'Change profile photo',onClose:closeSources},
      h('div',{className:'buddy-picker-actions'},
        h('button',{type:'button',onClick:()=>{closeSources();nativeCommand('profilePickPhoto')}},'Choose from Photos'),
        h('button',{type:'button',onClick:()=>{closeSources();nativeCommand('profileHeadshots')}},'Cartoon headshots'),
        h('button',{type:'button',onClick:()=>{closeSources();nativeCommand('profileFacebook')}},'Use Facebook photo'))));
}

function NativeRuns({native,day,findBuddies=false,historyPlayback=false,focusRun=null,embedded=false}) {
  const pastDay=!findBuddies&&!!day?.endedAt;
  const buddies=pastDay?[]:sessionBuddySkiers(native,day?.match||native?.resort);
  const demoDay=day||native?.session;
  const example=demoDay?.mode==='demo'&&Boolean(demoDay.runs?.length);
  const runs=findBuddies?(example?demoDay.runs:[]):day?.runs||[];
  const ownLocation=pastDay?null:native?.location;
  const coordinate=ownLocation||runs[0]?.segments?.[0]?.[0]||runs[0]?.points?.[0]||buddies[0]?.location;
  const match=(!findBuddies&&day?.match)||(!pastDay&&native?.resort)||
    (!native?.previewResort&&coordinate?{...coordinate,radius:1400,name:'Terrain Map'}:null);
  const resort=match?skiResorts[match.key]:skiResorts[native?.previewResort||'sugar'];
  if(findBuddies&&!match)return null;
  if(match?.key==='marshall-hill')return null;
  const fixes=run=>run.segments?.flat()||run.points||[];
  const features=[...runs.flatMap(fixes),...buddies.map(member=>member.location),...(ownLocation?[ownLocation]:[])];
  const alignment=terrainAlignment(match?.key,(findBuddies?native?.session:day)?.runs||[]);
  const art=resort===skiResorts.sugar?resort.terrain:undefined;
  const nativeMap={match,coordinate:ownLocation,buddies,buddy:native?.buddy,runs,findBuddies,features,art,alignment,focusRun,
    previewTrack:!findBuddies&&day?.track,sessionId:native?.session?.id,mapRevision:native?.mapRevision,example,
    officialMapDate:resort===skiResorts.sugar?native?.officialMapDate:undefined,
    officialMapFailed:native?.officialMapFailed};
  if(resort){
    return h(ResortRuns,{key:match?.key||resort.name,resort,day:day?.endedAt?day:undefined,detected:true,historyPlayback,embedded,
      nativeMap:match?nativeMap:undefined});
  }
  return h('section',null,!findBuddies&&!embedded&&title('Trail Map & Runs',match.name),
    h('h3',{className:'terrain-map-title'},'Terrain Map'),
    h('figure',{className:'trail-map'},
      h(MapViewer,{label:'Terrain Map',rotatable:true,aspect:1.5},h(NativeTerrainImage,nativeMap)),
      h(NativeTerrainCredit,{art})));
}

function NativeTerrainCredit({art}) {
  return h('figcaption',null,'Map data ',
    h('a',{href:'https://www.openstreetmap.org/copyright',target:'_blank',rel:'noopener'},'© OpenStreetMap contributors'),
    ' · Terrain ',
    h('a',{href:'https://opentopomap.org/',target:'_blank',rel:'noopener'},'OpenTopoMap (CC BY-SA)'),
    art&&h(React.Fragment,null,' and ',h('a',{href:'https://registry.opendata.aws/terrain-tiles/',target:'_blank',rel:'noopener'},'Mapzen')));
}

function insideTerrain(point) {
  return point.x>=0&&point.x<=400&&point.y>=0&&point.y<=266.667;
}

// Matched OpenStreetMap lift stations and trail junctions on each resort’s painted map.
// Triangles interpolate within the mapped ski area. Official overlays are approximate.
const officialMapCalibration={
  sugar:{
    anchors:[
      [-81.8598319,36.1300945,277,984],[-81.8753668,36.1247023,459,115],[-81.8659688,36.1293504,550,729],
      [-81.8750738,36.1249572,484,124],[-81.8599759,36.1307682,374,990],[-81.865471,36.1287281,412,715],
      [-81.8608878,36.1298849,300,930],[-81.8667879,36.1278659,375,605],[-81.8590566,36.1296028,142,999],
      [-81.8650092,36.1270396,147,656],[-81.8660148,36.1274574,253,676],[-81.871535,36.1237457,84,322],
      [-81.8586326,36.1311315,329,1063],[-81.8597787,36.1308951,368,1010],[-81.8726003,36.1249161,347,268],
      [-81.8630341,36.128828,287,752],[-81.8663118,36.127671,327,621],[-81.8734493,36.1276291,752,278],
      [-81.8594708,36.1298153,260,1005],[-81.8694397,36.1263795,324,469],[-81.8753775,36.1253325,528,153],
      [-81.8734083,36.1258782,530,371],[-81.8715094,36.1257605,344,363],[-81.8655542,36.1287158,427,716],
      [-81.8599284,36.1306323,383,984],
    ],
    faces:[
      [17,21,22],[8,9,11],[19,17,22],[19,22,11],[9,19,11],[11,3,1],[22,14,11],[21,14,22],
      [14,3,11],[8,15,9],[17,7,2],[19,7,17],[20,21,17],[3,20,1],[20,14,21],[14,20,3],
      [4,13,2],[13,17,2],[13,8,12],[5,15,2],[15,5,9],[6,15,8],[6,4,2],[15,6,2],
      [10,19,9],[10,7,19],[10,16,7],[16,10,9],[18,6,8],[18,0,6],[6,24,4],[0,24,6],
      [13,24,8],[24,13,4],[24,18,8],[18,24,0],[16,23,7],[7,23,2],[23,5,2],[5,23,9],
      [23,16,9],
    ],
  },
  beech:{
    anchors:[
      [-81.8790024,36.1929719,857.3,632.0],[-81.880442,36.185499,324.0,194.7],[-81.8886003,36.1870143,833.3,221.3],
      [-81.8806481,36.1852363,298.7,182.7],[-81.8786694,36.1931999,874.7,664.0],[-81.879171,36.1932858,938.7,645.3],
      [-81.8774996,36.1937301,804.0,776.0],[-81.8800844,36.1853573,306.7,188.0],[-81.8775862,36.1928175,713.3,705.3],
      [-81.8780357,36.1908209,553.3,534.7],[-81.8775048,36.1927975,700.0,714.7],[-81.8779578,36.1908181,537.3,541.3],
      [-81.8769633,36.193046,669.3,728.0],[-81.8768642,36.1859679,85.3,337.3],[-81.8784663,36.1929619,833.3,621.3],
      [-81.8773527,36.1905086,434.7,537.3],[-81.8770022,36.189956,338.7,512.0],[-81.8766689,36.1871058,198.7,342.7],
      [-81.8784316,36.1921077,616.0,578.7],
    ],
    faces:[
      [3,1,2],[1,9,2],[7,1,3],[7,13,1],[13,7,3],[8,12,6],[8,14,18],[16,17,12],
      [17,16,9],[1,17,9],[13,17,1],[15,16,12],[16,15,9],[0,14,5],[14,0,18],[18,0,9],
      [9,0,2],[0,5,2],[14,4,5],[4,14,8],[5,4,6],[4,8,6],[8,10,12],[10,15,12],
      [10,8,18],[15,10,18],[11,18,9],[15,11,9],[11,15,18],
    ],
  },
  hatley:{
    anchors:[
      [-82.5087033,35.954243,266,661],[-82.5084503,35.9482263,565,163],[-82.5083845,35.948164,554,158],
      [-82.5096758,35.9504031,585,306],[-82.5085492,35.9503535,456,319],[-82.5057333,35.9502881,239,309],
      [-82.5054612,35.9480444,335,156],[-82.5081799,35.9482716,535,160],[-82.5086382,35.9503672,420,337],
      [-82.5070797,35.9524658,238,496],[-82.5083889,35.9510233,395,382],[-82.5067589,35.9507732,301,351],
      [-82.5090967,35.952431,450,489],[-82.5074767,35.9529174,238,545],[-82.5091857,35.954115,337,673],
      [-82.5088993,35.9538105,315,628],[-82.5047545,35.949461,216,206],[-82.5053796,35.9507697,185,362],
      [-82.5059079,35.9502608,247,306],[-82.5083645,35.9542327,221,625],[-82.5079492,35.9536144,218,538],
    ],
    faces:[
      [2,7,1],[7,2,6],[4,6,16],[11,9,12],[15,14,12],[15,0,14],[8,7,6],[4,8,6],
      [11,17,9],[10,11,12],[10,8,4],[9,13,12],[13,15,12],[0,20,19],[15,20,0],[13,20,15],
      [20,13,9],[20,17,19],[17,20,9],[7,3,1],[8,3,7],[3,10,12],[10,3,8],[14,3,12],
      [17,5,16],[5,17,11],[5,18,16],[18,5,11],[18,4,16],[18,10,4],[10,18,11],
    ],
  },
};

function terrainAlignment(key,runs) {
  const map=officialMapCalibration[key];
  if(map){
    const [summit,base]={sugar:[1,0],beech:[7,6],hatley:[1,0]}[key];
    const bounds=map.anchors.map(([longitude,latitude])=>({longitude,latitude}));
    return {summit:bounds[summit],base:bounds[base],bounds};
  }
  const longest=runs.reduce((best,run)=>!best||run.ft>best.ft?run:best,null);
  const segments=longest?.segments||(longest?.points?[longest.points]:[]);
  const summit=segments[0]?.[0],base=segments.at(-1)?.at(-1);
  return summit&&base?{summit,base}:null;
}

// WGS84 trail centerlines from OpenStreetMap matched to the ski-area illustration.
// Each vertex stores longitude, latitude, and the corresponding pixel at 806 × 1200.
const sugarOfficialTrails=[
  [ // Summit to Northridge
    [-81.8753668,36.1247023,459.0,115.0],[-81.8750779,36.1248019,520.0,142.0],
  ],
  [ // Northridge
    [-81.8750779,36.1248019,520.0,142.0],[-81.8752115,36.1249875,534.0,148.0],[-81.875316,36.1251469,545.8,153.0],
    [-81.8753775,36.1253325,558.4,158.3],[-81.8753994,36.1254862,568.4,162.9],[-81.8753531,36.1256518,579.3,168.0],
    [-81.8752506,36.125847,592.9,174.4],[-81.8752021,36.1260619,607.0,181.0],[-81.8751749,36.1261821,614.5,185.4],
    [-81.8749594,36.1267533,651.0,207.0],[-81.8749235,36.1268485,657.1,210.6],[-81.8748674,36.1269608,664.5,215.0],
    [-81.874616,36.1271678,682.2,225.4],[-81.8744656,36.1272038,690.0,230.0],[-81.8743109,36.1272408,698.0,234.7],
    [-81.8741208,36.1273534,709.6,241.6],[-81.873989,36.1274949,720.4,248.1],[-81.8739253,36.1275899,727.0,252.0],
    [-81.8738911,36.1276409,729.9,255.0],[-81.8738149,36.1277226,734.9,260.2],[-81.8736934,36.1277586,740.0,265.6],
    [-81.873586,36.1277277,744.6,270.3],[-81.8734978,36.127683,748.7,274.6],[-81.8734493,36.1276291,752.0,278.0],
  ],
  [ // Switchback
    [-81.8734493,36.1276291,752.0,278.0],[-81.873399,36.1275377,739.0,278.9],[-81.8733883,36.1274418,726.4,279.8],
    [-81.8733974,36.1273173,710.1,280.9],[-81.8734461,36.1271951,693.4,282.8],[-81.8735056,36.1270754,676.7,284.7],
    [-81.8735433,36.1269907,665.0,286.0],[-81.8735651,36.1269419,658.4,287.5],[-81.8736352,36.1267769,636.2,292.7],
    [-81.8736657,36.1266362,618.0,297.0],[-81.8736766,36.1265857,611.5,298.7],[-81.8736618,36.1264069,588.8,304.6],
    [-81.873589,36.126324,576.0,308.0],[-81.8735312,36.1262582,565.5,308.9],[-81.873338,36.1261161,538.0,311.2],
    [-81.8732679,36.1260767,529.0,312.0],[-81.8730388,36.1259481,499.5,311.4],[-81.8728372,36.1258913,477.0,311.0],
    [-81.8723761,36.1257613,427.8,326.5],[-81.8723284,36.1257613,423.0,328.0],[-81.8718541,36.1257608,378.0,350.0],
    [-81.8715094,36.1257605,344.0,363.0],
  ],
  [ // Upper Flying Mile above Switchback
    [-81.8726003,36.1249161,347.0,268.0],[-81.872438,36.1250274,349.7,281.1],[-81.8723464,36.1251507,352.0,292.0],
    [-81.8722215,36.1253186,352.5,307.2],[-81.8720725,36.1254495,353.0,321.0],[-81.8719731,36.1255368,351.8,330.1],
    [-81.8717952,36.1256226,350.0,343.0],[-81.8715094,36.1257605,344.0,363.0],
  ],
  [ // Upper Flying Mile to Sugar Slalom
    [-81.8715094,36.1257605,344.0,363.0],[-81.8710489,36.125907,341.0,387.0],[-81.8708089,36.1259833,338.7,399.4],
    [-81.870519,36.126057,336.0,414.0],[-81.8701646,36.1261873,332.5,432.7],[-81.8700007,36.1262306,331.0,441.0],
    [-81.869735,36.1263007,327.7,454.3],[-81.8694397,36.1263795,324.0,469.0],
  ],
  [ // Upper Flying Mile to Easy Street Extension
    [-81.8694397,36.1263795,324.0,469.0],[-81.8690299,36.126545,322.8,489.2],[-81.868773,36.1266895,322.0,503.0],
    [-81.8686685,36.1267482,321.5,508.6],[-81.8684438,36.1268744,320.6,520.7],[-81.8682266,36.1270123,319.6,532.8],
    [-81.8680923,36.1270873,319.0,540.0],[-81.8679876,36.1271458,317.7,545.5],[-81.8676363,36.1273002,313.5,562.6],
    [-81.8674165,36.1273812,311.0,573.0],[-81.8672595,36.1274391,312.2,580.5],[-81.8668574,36.1275452,315.0,599.0],
    [-81.866803,36.1275595,316.2,601.2],[-81.8663118,36.127671,327.0,621.0],
  ],
  [ // Upper Flying Mile below the extension
    [-81.8663118,36.127671,327.0,621.0],[-81.8658947,36.1278062,325.3,638.2],[-81.8655994,36.1279316,324.0,651.0],
    [-81.8654561,36.1279924,321.5,656.7],[-81.8649671,36.1282169,313.0,676.6],[-81.8649047,36.1282361,312.0,679.0],
    [-81.8645248,36.1283533,308.8,694.3],[-81.8643063,36.1284115,307.0,703.0],[-81.864124,36.12846,304.2,709.8],
    [-81.8635929,36.1286163,296.0,730.0],[-81.8630341,36.128828,287.0,752.0],
  ],
  [ // Lower Flying Mile
    [-81.8630341,36.128828,287.0,752.0],[-81.8625529,36.1290159,280.0,788.0],[-81.8619943,36.1292341,267.1,828.6],
    [-81.8617649,36.129318,261.4,844.9],[-81.8615355,36.1293878,255.7,860.7],[-81.861338,36.1294333,251.0,874.0],
    [-81.8607453,36.1295697,246.0,916.0],[-81.8605934,36.1296047,246.8,926.8],[-81.8601787,36.1297263,249.0,957.0],
    [-81.8601289,36.1297409,249.8,960.5],[-81.8597288,36.129792,256.0,987.6],[-81.8594708,36.1298153,260.0,1005.0],
  ],
  [ // Gunther’s Way
    [-81.8734493,36.1276291,752.0,278.0],[-81.8731045,36.1277948,743.0,303.4],[-81.8729687,36.1278039,740.0,312.0],
    [-81.8725854,36.1278297,728.0,334.8],[-81.8723332,36.1278633,720.0,350.0],[-81.871986,36.1279096,705.6,368.7],
    [-81.8715356,36.1279682,687.0,393.0],[-81.8714484,36.1279795,683.6,397.9],[-81.8709726,36.1280044,665.5,424.2],
    [-81.8707282,36.1280447,656.0,438.0],[-81.870398,36.1280992,643.9,457.1],[-81.8698604,36.128214,623.9,488.6],
    [-81.8691869,36.1283588,599.0,528.1],[-81.8690637,36.1284105,594.0,536.0],[-81.8687111,36.1285584,577.2,556.7],
    [-81.8684701,36.1287449,563.0,574.0],[-81.8684144,36.128788,562.5,579.1],[-81.8681383,36.1289715,560.0,603.0],
    [-81.8678894,36.1291369,572.4,620.7],[-81.8676436,36.1292406,583.0,636.0],[-81.8675118,36.1292962,580.1,645.5],
    [-81.867237,36.1293423,574.6,663.6],[-81.8671584,36.1293169,573.0,669.0],[-81.8669853,36.1292608,565.4,679.0],
    [-81.8667637,36.1291514,554.9,692.9],[-81.8666043,36.1291013,548.0,702.0],[-81.8665257,36.1290766,543.8,705.8],
    [-81.8663459,36.1290464,534.6,714.0],[-81.8661661,36.1290428,525.6,722.0],[-81.8658607,36.1290955,510.0,736.0],
  ],
  [ // Easy Street above Gunther’s Way
    [-81.8655542,36.1287158,427.0,716.0],[-81.8656577,36.128794,448.0,714.3],[-81.8656777,36.1288087,452.0,714.0],
    [-81.8657744,36.12888,470.1,721.1],[-81.8657919,36.1289048,475.0,723.0],[-81.8658463,36.1289819,490.3,728.7],
    [-81.8658607,36.1290955,510.0,736.0],
  ],
  [ // Easy Street below Gunther’s Way
    [-81.8658607,36.1290955,510.0,736.0],[-81.8657847,36.1291317,507.2,738.8],[-81.8655229,36.1292022,498.6,747.4],
    [-81.8652443,36.1292731,489.5,756.5],[-81.8649667,36.1293073,483.1,767.0],[-81.8645766,36.129338,474.8,782.2],
    [-81.8643545,36.1293768,470.0,791.0],[-81.8637032,36.1295879,455.5,818.4],[-81.8635936,36.1296243,453.0,823.0],
    [-81.8629785,36.1298287,438.4,848.5],[-81.8627318,36.1298497,433.0,858.0],[-81.8624539,36.1298733,427.3,868.9],
    [-81.8621122,36.1298733,420.3,882.3],[-81.8617636,36.129943,412.9,896.3],[-81.861408,36.1300545,406.8,912.0],
    [-81.8612099,36.1301426,403.3,921.4],[-81.8610249,36.1302413,399.9,930.5],[-81.8607798,36.1302926,396.0,941.0],
    [-81.8605031,36.130313,392.4,952.7],[-81.8602112,36.1303663,388.6,965.4],[-81.8600219,36.1304992,385.4,976.0],
    [-81.8599284,36.1306323,383.0,984.0],
  ],
  [ // Easy Street Extension
    [-81.8663118,36.127671,327.0,621.0],[-81.8663703,36.1279211,360.7,629.6],[-81.8663979,36.1279881,370.0,632.0],
    [-81.8664546,36.1281254,386.1,643.5],[-81.8664696,36.128332,409.0,660.0],[-81.8664723,36.128369,413.1,663.0],
    [-81.8663747,36.1285948,439.5,682.2],[-81.8662913,36.1286968,453.0,692.0],[-81.8662123,36.1287936,464.2,703.2],
    [-81.8660864,36.128922,480.0,719.0],[-81.8660351,36.1289744,487.9,723.5],[-81.8658607,36.1290955,510.0,736.0],
  ],
  [ // Big Birch
    [-81.8650092,36.1270396,147.0,656.0],[-81.8648246,36.1275403,178.5,673.6],[-81.8647984,36.1275758,181.0,675.0],
    [-81.8646293,36.1278045,196.9,684.2],[-81.8643829,36.1280082,214.0,694.0],[-81.8642731,36.1280989,221.2,699.0],
    [-81.8638585,36.1283769,246.0,716.0],[-81.8636436,36.128521,256.1,727.8],[-81.8633198,36.1286841,270.0,744.0],
    [-81.8630341,36.128828,287.0,752.0],
  ],
  [ // Oma’s Meadow
    [-81.8715871,36.1238263,84.0,322.0],[-81.8714065,36.1239525,90.8,331.5],[-81.871304,36.1240116,94.3,336.6],
    [-81.8710795,36.1241102,101.5,346.8],[-81.8707019,36.1242301,113.0,363.0],[-81.8704387,36.1243667,121.0,376.1],
    [-81.870327,36.1244377,124.6,382.1],[-81.8701655,36.1245854,130.8,392.3],[-81.8699255,36.1247852,139.6,406.7],
    [-81.8698654,36.1249931,146.0,417.9],[-81.8697373,36.1250961,150.3,425.6],[-81.8693328,36.1253426,162.4,447.3],
    [-81.8690503,36.1254645,170.0,461.0],[-81.8688536,36.1255493,174.8,470.8],[-81.8685412,36.1257031,182.7,486.9],
    [-81.8683161,36.1258529,188.9,499.7],[-81.8682098,36.1259788,193.0,508.0],[-81.8680347,36.1261863,198.6,522.2],
    [-81.8677671,36.1264009,205.4,539.3],[-81.8675799,36.1265427,210.0,551.0],[-81.8675134,36.1265931,212.1,554.9],
    [-81.8673411,36.1267398,218.0,565.7],[-81.8669435,36.1268255,227.6,583.4],[-81.8666741,36.1269601,235.0,597.0],
    [-81.8663752,36.1271483,241.5,614.4],[-81.8660562,36.1272905,247.7,631.1],[-81.8658852,36.1274542,250.1,643.8],
    [-81.865699,36.1275778,252.2,655.4],[-81.8654501,36.1276626,254.5,668.5],[-81.8652241,36.1277319,252.9,680.0],
    [-81.864937,36.1277976,249.5,694.2],[-81.8647,36.1278166,246.8,705.6],[-81.8646293,36.1278045,246.0,709.0],
  ],
  [ // Sugar Slalom
    [-81.8726003,36.1249161,347.0,268.0],[-81.8723853,36.1248376,332.2,273.1],[-81.8722783,36.1248639,325.2,275.4],
    [-81.8720953,36.1248752,313.7,279.4],[-81.8720247,36.1249562,306.0,282.0],[-81.8718321,36.1251773,290.6,297.9],
    [-81.8715934,36.1253174,277.0,312.0],[-81.8713298,36.1254264,270.5,330.5],[-81.8710421,36.1254809,264.0,349.0],
    [-81.8705994,36.1255543,270.7,378.2],[-81.8704619,36.1256071,273.0,388.0],[-81.8701817,36.1257146,283.6,405.6],
    [-81.8698431,36.1259148,298.0,429.4],[-81.8696121,36.1261087,310.1,447.9],[-81.8694802,36.1262626,318.5,460.7],
    [-81.8694397,36.1263795,324.0,469.0],
  ],
];

function projectSugarOfficialTrail(location) {
  const longitudeScale=111195*Math.cos(location.latitude*Math.PI/180);
  let best=null;
  let closest=32**2;
  for(const trail of sugarOfficialTrails){
    for(let i=1;i<trail.length;i++){
      const a=trail[i-1],b=trail[i];
      const x=(b[0]-a[0])*longitudeScale,y=(b[1]-a[1])*111195;
      const dx=(location.longitude-a[0])*longitudeScale,dy=(location.latitude-a[1])*111195;
      const t=clamp((dx*x+dy*y)/(x*x+y*y),0,1);
      const distance=(dx-t*x)**2+(dy-t*y)**2;
      if(distance<closest){
        closest=distance;
        best={x:a[2]+t*(b[2]-a[2]),y:a[3]+t*(b[3]-a[3])};
      }
    }
  }
  return best;
}

function nativeOfficialProjection(key) {
  const map=officialMapCalibration[key];
  if(!map)return null;
  return location=>{
    if(key==='sugar'){
      const trailPoint=projectSugarOfficialTrail(location);
      if(trailPoint)return trailPoint;
    }
    let best=null;
    for(const [i,j,k] of map.faces){
      const a=map.anchors[i],b=map.anchors[j],c=map.anchors[k];
      const bx=b[0]-a[0],by=b[1]-a[1],cx=c[0]-a[0],cy=c[1]-a[1];
      const dx=location.longitude-a[0],dy=location.latitude-a[1];
      const determinant=bx*cy-by*cx;
      const u=(dx*cy-dy*cx)/determinant,v=(bx*dy-by*dx)/determinant;
      const w=1-u-v;
      if(Math.min(u,v,w)>=-1e-7)return {x:a[2]*w+b[2]*u+c[2]*v,y:a[3]*w+b[3]*u+c[3]*v};
      // Allow nearby GPS scatter to reach the map edge without extrapolating the illustration.
      for(const [from,to] of [[a,b],[b,c],[c,a]]){
        const scale=Math.cos(location.latitude*Math.PI/180);
        const x=(to[0]-from[0])*scale,y=to[1]-from[1];
        const ax=(location.longitude-from[0])*scale,ay=location.latitude-from[1];
        const t=clamp((ax*x+ay*y)/(x*x+y*y),0,1);
        const distance=Math.hypot(ax-t*x,ay-t*y)*111195;
        if(distance<45&&(!best||distance<best.distance)){
          best={distance,x:from[2]+t*(to[2]-from[2]),y:from[3]+t*(to[3]-from[3])};
        }
      }
    }
    return best;
  };
}

function nativeRunTracks(runs, project, scale=1, focusRun=null) {
  const draw=(run,index)=>{
    const tracks=[];
    for(const segment of run.segments||(run.points?[run.points]:[])){
      let points=[];
      for(const fix of segment){
        const point=project(fix);
        if(point)points.push(point.x+','+point.y);
        else{
          if(points.length>=2)tracks.push(points);
          points=[];
        }
      }
      if(points.length>=2)tracks.push(points);
    }
    return h('g',{key:index,fill:'none',strokeLinecap:'round',strokeLinejoin:'round',opacity:focusRun===null||focusRun===index?1:.16},
      ...tracks.map((points,part)=>h('g',{key:part},
        h('polyline',{points:points.join(' '),stroke:'white',strokeWidth:6*scale}),
        h('polyline',{points:points.join(' '),stroke:['#116abc','#7846b4','#e85813'][index%3],strokeWidth:3.5*scale}))));
  };
  const layers=runs.map(draw);
  if(focusRun!==null&&layers[focusRun])layers.push(...layers.splice(focusRun,1));
  return layers;
}

function useTerrainTiles(tileURLs) {
  const [loaded,setLoaded]=React.useState('');
  React.useEffect(()=>{
    if(!tileURLs)return;
    let probes=[];
    const cancel=()=>{
      for(const image of probes){image.onload=null;image.onerror=null}
      probes=[];
    };
    const load=()=>{
      cancel();
      const urls=[...new Set(tileURLs.split('\n'))];
      let remaining=urls.length;
      for(const url of urls){
        const image=new Image();
        probes.push(image);
        image.onload=()=>{
          if(--remaining===0)setLoaded(tileURLs);
        };
        image.onerror=()=>setLoaded(value=>value===tileURLs?'':value);
        image.src=url;
      }
    };
    load();
    window.addEventListener('online',load);
    return ()=>{
      cancel();
      window.removeEventListener('online',load);
    };
  },[tileURLs]);
  return tileURLs!==''&&loaded===tileURLs;
}

function NativeTerrainImage({match,coordinate,buddies=[],buddy,runs=[],features=[],art,alignment,focusRun=null,people=null,onOwn,onBuddy}) {
  const [found,setFound]=React.useState(null);
  const [size,setSize]=React.useState({width:360,height:240});
  const surface=React.useRef(null);
  React.useLayoutEffect(()=>{
    const observer=new ResizeObserver(([entry])=>{
      const {width,height}=entry.contentRect;
      if(width>=116&&height>=96)setSize({width,height});
    });
    observer.observe(surface.current);
    return()=>observer.disconnect();
  },[]);
  const tileMap=resortTerrain(match,coordinate||match,features,alignment);
  const tileURLs=tileMap.images.map(tile=>tile.url).join('\n');
  const ready=useTerrainTiles(art?tileURLs:'');
  const useArtwork=art&&(!ready||!tileMap.images.length);
  const project=tileMap.point;
  const own=coordinate&&project(coordinate);
  const buddiesWithLocations=buddies.map(member=>({...member,...project(member.location)}));
  const markers=placeBuddyCards(buddiesWithLocations.filter(insideTerrain),size.width,size.height);
  return h('div',{ref:surface,className:'terrain resort-terrain-tiles',role:'group','aria-label':'Terrain map of '+match.name},
    useArtwork?h('img',{src:art,alt:'',draggable:false,style:tileMap.mappedImage(
      {longitude:-81.879,latitude:36.135},{longitude:-81.855,latitude:36.135})}):
      tileMap.images.map((tile,index)=>h('img',{key:tile.url+':'+index,src:tile.url,alt:'',draggable:false,style:tile.style})),
    h('svg',{viewBox:'0 0 400 266.667','aria-hidden':true},
      ...nativeRunTracks(runs,project,1,focusRun),
      !people&&own&&insideTerrain(own)&&h('circle',{cx:own.x,cy:own.y,r:5,fill:'#076fc6',stroke:'#fff',strokeWidth:2})),
    ...((people||[]).flatMap(person=>{
      const point=project(person.location);
      return point&&insideTerrain(point)?[h(MapBuddyPin,{key:person.id,person,x:point.x/4,y:point.y/266.667*100,
        onClick:person.own?onOwn:person.incident&&!person.foundBy?()=>onBuddy(person):undefined})]:[];
    })),
    ...markers.map(member=>h(BuddyPin,{key:member.id,member,ownLocation:coordinate,
      onFound:setFound,busy:buddy?.busy})),
    found&&h(BuddyFoundPrompt,{member:found,buddy,onClose:()=>setFound(null)}));
}

