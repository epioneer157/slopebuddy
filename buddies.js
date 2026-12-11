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

function readBuddyParties() {
  try{
    return Object.keys(localStorage)
      .filter(key=>key.startsWith(buddyPartyPrefix))
      .map(key=>JSON.parse(localStorage.getItem(key)))
      .filter(party=>party&&!party.ended)
      .map(party=>({...party,members:party.invitees.map(id=>({
        id,status:localStorage.getItem(buddyReplyPrefix+party.id+':'+id)||'pending',
      }))}))
      .sort((first,second)=>second.startedAt-first.startedAt);
  }catch{return []}
}

function createBuddyParty(owner,invitees,resort) {
  const party={id:crypto.randomUUID(),owner,invitees,resort,startedAt:Date.now()};
  localStorage.setItem(buddyPartyPrefix+party.id,JSON.stringify(party));
  return party.id;
}

function replyToBuddyInvite(partyId,recipient,status) {
  const party=JSON.parse(localStorage.getItem(buddyPartyPrefix+partyId));
  const key=buddyReplyPrefix+partyId+':'+recipient;
  if(!party||party.ended||!party.invitees.includes(recipient)||localStorage.getItem(key))return false;
  localStorage.setItem(key,status);
  return true;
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

function BuddyGroup({party,profileId,buddies}) {
  if(!party)return null;
  const host=party.owner===profileId;
  return h('section',{className:'panel buddy-group','aria-label':'Ski buddies'},
    h('h3',null,host?'Ski buddies':'Skiing with '+buddyName(party.owner)),
    host?h('ul',null,...party.members.map(member=>h('li',{key:member.id},
      h('b',null,buddyName(member.id)),h('span',null,
        member.status==='accepted'?'Accepted':member.status==='declined'?'Declined':'Invited')))):null,
    buddies.length>0&&h('p',null,'Simulated map positions: '+buddies.map(buddyName).join(', ')));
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
