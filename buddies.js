// Same-origin prototype profiles. Delivery and replies are shared by tabs in this browser.
const buddyProfiles=[
  {id:'john',name:'John'},
  {id:'avery',name:'Avery'},
  {id:'jordan',name:'Jordan'},
  {id:'casey',name:'Casey'},
];
const buddyPartyPrefix='slope-buddy-party:';
const buddyReplyPrefix='slope-buddy-reply:';
const buddyName=id=>buddyProfiles.find(profile=>profile.id===id)?.name||'Skier';
const buddyReplyKey=(party,id)=>buddyReplyPrefix+party.id+':'+id+
  (party.inviteTokens?.[id]?':'+party.inviteTokens[id]:'');
const buddyStatusLabel={pending:'Invited',accepted:'Accepted',declined:'Declined'};

function readBuddyParties() {
  try{
    return Object.keys(localStorage)
      .filter(key=>key.startsWith(buddyPartyPrefix))
      .map(key=>JSON.parse(localStorage.getItem(key)))
      .filter(party=>party&&!party.ended)
      .map(party=>({...party,members:party.invitees.map(id=>({
        id,status:localStorage.getItem(buddyReplyKey(party,id))||'pending',
      }))}))
      .sort((first,second)=>second.startedAt-first.startedAt);
  }catch{return []}
}

function createBuddyParty(owner,invitees,resort) {
  const party={id:crypto.randomUUID(),owner,invitees,resort,startedAt:Date.now()};
  localStorage.setItem(buddyPartyPrefix+party.id,JSON.stringify(party));
  return party.id;
}

function replyToBuddyInvite(invitation,recipient,status) {
  const party=JSON.parse(localStorage.getItem(buddyPartyPrefix+invitation.id));
  if(!party||party.ended||!party.invitees.includes(recipient))return false;
  const key=buddyReplyKey(party,recipient);
  if(key!==buddyReplyKey(invitation,recipient)||localStorage.getItem(key))return false;
  localStorage.setItem(key,status);
  return true;
}

function updateBuddyParty(id,owner,{invite=[],remove,resort}) {
  const key=buddyPartyPrefix+id;
  const party=JSON.parse(localStorage.getItem(key));
  if(!party||party.ended||party.owner!==owner)return false;
  const additions=invite.filter(id=>id!==owner&&!party.invitees.includes(id));
  const inviteTokens={...party.inviteTokens};
  for(const id of additions)inviteTokens[id]=crypto.randomUUID();
  delete inviteTokens[remove];
  localStorage.setItem(key,JSON.stringify({...party,inviteTokens,resort:party.resort||resort,
    invitees:[...party.invitees.filter(id=>id!==remove),...additions]}));
  return true;
}

function buddyActivity(parties,profileId) {
  return JSON.stringify(parties.flatMap(party=>party.members
    .filter(member=>member.id===profileId||(party.owner===profileId&&member.status!=='pending'))
    .map(member=>[buddyReplyKey(party,member.id),member.status])).sort());
}

function endBuddyParty(id) {
  const key=buddyPartyPrefix+id;
  const party=JSON.parse(localStorage.getItem(key));
  if(party&&!party.ended)localStorage.setItem(key,JSON.stringify({...party,ended:true}));
}

function BuddyPicker({profileId,onStart,onClose}) {
  const dialog=React.useRef(null);
  const [picking,setPicking]=React.useState(false);
  const [selected,setSelected]=React.useState([]);
  const [error,setError]=React.useState(false);
  React.useLayoutEffect(()=>{dialog.current.showModal()},[]);

  function start(ids) {
    if(!onStart(ids))setError(true);
  }

  return h('dialog',{className:'buddy-picker',ref:dialog,'aria-labelledby':'buddy-picker-title',onClose},
    h(CloseButton,{className:'buddy-picker-close',label:'Close buddy picker',onClick:()=>dialog.current.close()}),
    h('h2',{id:'buddy-picker-title'},picking?'Choose buddies':'Add buddies?'),
    picking&&h('fieldset',{className:'buddy-options'},
      h('legend',null,'Select buddies to invite'),
      ...buddyProfiles.filter(profile=>profile.id!==profileId).map(profile=>
        h('label',{key:profile.id},h('input',{type:'checkbox',checked:selected.includes(profile.id),
          onChange:event=>setSelected(event.target.checked?[...selected,profile.id]:selected.filter(id=>id!==profile.id))}),
        profile.name))),
    error&&h('p',{className:'resort-location-status',role:'alert'},'Invitations could not be saved. Try again or start solo.'),
    h('div',{className:'buddy-picker-actions'},
      picking?h('button',{type:'button',className:'hot',disabled:!selected.length,onClick:()=>start(selected)},'Start & invite'):
        h('button',{type:'button',className:'hot',onClick:()=>setPicking(true)},'Add buddies'),
      h('button',{type:'button',onClick:()=>start([])},'Start solo')));
}

function BuddyInvitations({invitations,onReply}) {
  return h('section',{className:'panel buddy-invitations','aria-label':'Buddy invitations'},
    h('h3',null,'Invitations'),
    ...invitations.map(party=>h('div',{className:'buddy-invitation',key:party.id},
      h('p',null,h('b',null,buddyName(party.owner)), ' invited you to ski',
        party.resort?.name?' at '+party.resort.name:'','.'),
      h('div',{className:'buddy-reply-actions'},
        h('button',{'aria-label':'Accept invitation from '+buddyName(party.owner),onClick:()=>onReply(party,'accepted')},'Accept'),
        h('button',{'aria-label':'Decline invitation from '+buddyName(party.owner),onClick:()=>onReply(party,'declined')},'Decline')))));
}

function BuddiesScreen({profileId,ownParty,joinedParty,active,invitations,buddies,onReply,onEdit,onFind}) {
  const [selected,setSelected]=React.useState([]);
  const available=active?buddyProfiles.filter(profile=>profile.id!==profileId&&
    !ownParty?.members.some(member=>member.id===profile.id)):[];
  const invite=available.filter(profile=>selected.includes(profile.id)).map(profile=>profile.id);
  return h('div',null,title('Buddies'),
    invitations.length>0&&h(BuddyInvitations,{invitations,onReply}),
    (active||joinedParty)&&h('button',{className:'hot full buddy-find',onClick:onFind},icon('pin'),'Find Buddies'),
    active&&h('section',{className:'panel buddy-group','aria-labelledby':'session-buddies'},
      h('h3',{id:'session-buddies'},'Session Buddies'),
      ownParty?.members.length?h('ul',null,...ownParty.members.map(member=>
        h('li',{key:member.id},h('div',null,h('b',null,buddyName(member.id)),
          h('span',{className:'buddy-status '+member.status},buddyStatusLabel[member.status])),
          h('button',{type:'button','aria-label':'Remove '+buddyName(member.id),
            onClick:()=>onEdit({remove:member.id})},'Remove')))):
        h('p',null,'No buddies have been invited to your session.')),
    active&&available.length>0&&h('section',{className:'panel buddy-group','aria-labelledby':'add-session-buddies'},
      h('h3',{id:'add-session-buddies'},'Add Buddies'),
      h('fieldset',{className:'buddy-options','aria-labelledby':'add-session-buddies'},
        ...available.map(profile=>h('label',{key:profile.id},
          h('input',{type:'checkbox',checked:selected.includes(profile.id),
            onChange:event=>setSelected(event.target.checked?[...selected,profile.id]:selected.filter(id=>id!==profile.id))}),
          profile.name))),
      h('button',{type:'button',className:'full',disabled:!invite.length,
        onClick:()=>{if(onEdit({invite}))setSelected([])}},'Send Invitations')),
    !active&&joinedParty&&h('section',{className:'panel buddy-group'},
      h('h3',null,'Skiing with '+buddyName(joinedParty.owner)),
      h('ul',null,...buddies.map(id=>h('li',{key:id},h('b',null,buddyName(id)),
        h('span',{className:'buddy-status accepted'},'Accepted'))))),
    !active&&!joinedParty&&!invitations.length&&h('div',{className:'panel buddy-group'},
      h('p',null,'Start a ski session to invite buddies.')));
}

function buddyMapMarkers({buddies=[],width,height,tracks=[],official=false}) {
  return buddies.map(id=>{
    const slot=buddyProfiles.findIndex(profile=>profile.id===id);
    const run=tracks.length?tracks[slot%tracks.length]:undefined;
    const points=run&&(official?run.officialPoints:run.points);
    const [x,y]=points?points[Math.round((points.length-1)*(slot%2===0?.35:.63))]:
      [width*(.24+slot*.17),height*(slot%2===0?.42:.62)];
    const scale=width/400;
    return h('g',{key:id,className:'buddy-marker'},
      h('circle',{cx:x,cy:y,r:6*scale,fill:'#25f5ad',stroke:'#062842',strokeWidth:2*scale}),
      h('text',{x,y:y-11*scale,textAnchor:'middle',fontSize:13*scale,fontWeight:800,
        fill:'#fff',stroke:'#062842',strokeWidth:2.8*scale,paintOrder:'stroke'},buddyName(id)));
  });
}
