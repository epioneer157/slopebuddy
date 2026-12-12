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

function NativeStartPicker({onStart,onClose,hasFriends}) {
  const dialog=React.useRef(null);
  React.useLayoutEffect(()=>{dialog.current.showModal()},[]);
  return h('dialog',{className:'buddy-picker',ref:dialog,'aria-labelledby':'native-picker-title',onClose},
    h(CloseButton,{className:'buddy-picker-close',label:'Close buddy picker',onClick:()=>dialog.current.close()}),
    h('h2',{id:'native-picker-title'},'Add buddies?'),
    h('div',{className:'buddy-picker-actions'},
      h('button',{className:'hot',onClick:()=>onStart([true])},hasFriends?'Ski with Buddies':'Add buddies'),
      h('button',{onClick:()=>onStart([])},'Start solo')));
}

function NativeBuddies({buddy,active,onFind}) {
  const [ownName,setOwnName]=React.useState('');
  const [name,setName]=React.useState('');
  const [email,setEmail]=React.useState('');
  const [code,setCode]=React.useState('');
  const [copied,setCopied]=React.useState(false);
  const [removing,setRemoving]=React.useState(null);
  const members=buddy?.roster?.members||[];
  const groups=buddy?.roster?.groups||[];
  const haveName=buddy?.hasIdentity||!!ownName.trim();
  const pending=buddy?.pendingCode;
  const action=(label,command,value,disabled=false,style='')=>
    h('button',{type:'button',className:style,disabled,onClick:()=>nativeCommand(command,value)},label);
  const field=(label,value,change,opts={})=>
    h('label',{className:'buddy-native-field'},label,
      h('input',{value,onChange:event=>change(event.target.value),autoCorrect:'off',
        autoCapitalize:opts.autoCapitalize||'words',maxLength:opts.maxLength||40,type:opts.type||'text'}));

  return h('div',null,title('Buddies'),
    active&&h('button',{className:'hot full buddy-find',onClick:onFind},icon('pin'),'Find Buddies'),
    buddy&&!buddy.configured&&h('section',{className:'panel buddy-group'},h('p',null,'Buddies service unavailable.')),
    buddy?.configured&&h(React.Fragment,null,
      !buddy.hasIdentity&&h('section',{className:'panel buddy-group'},h('h3',null,'Your Profile'),
        field('Your name',ownName,setOwnName)),
      pending&&h('section',{className:'panel buddy-invitations','aria-label':'Buddy invitation'},
        h('h3',null,'Invitation'),
        h('p',null,buddy.inviter?buddy.inviter+' invited you to their SlopeBuddy friends list.':
          haveName?'Join this friends list.':'Enter your name above to join.'),
        buddy.inviter?h('div',{className:'buddy-reply-actions'},
          action('Join Friends List','accept',undefined,buddy.busy),action('Cancel','decline')):
          h('div',{className:'buddy-reply-actions'},h('button',{disabled:!haveName||buddy.busy,
            onClick:()=>nativeCommand('join',pending,{name:ownName.trim(),direct:buddy.joinOnOpen})},buddy.joinOnOpen?'Join Friends List':'Open Invitation'),action('Cancel','decline'))),
      active&&h('section',{className:'panel buddy-group'},
        h('h3',null,'Location Sharing'),
        h('p',null,buddy.sharing?'Accepted members of your selected group who are sharing can see you on Terrain Map.':'Your location is private.'),
        groups.length>1&&h('label',{className:'buddy-native-field'},'Ski group',
          h('select',{value:buddy.selectedGroup||'',onChange:event=>nativeCommand('selectGroup',event.target.value)},
            ...groups.map(group=>h('option',{key:group.id,value:group.id},group.name+'’s group')))),
        action(buddy.sharing?'Stop Sharing':'Share My Location','sharing',buddy.sharing?'no':'yes',false,'full')),
      h('section',{className:'panel buddy-group'},h('h3',null,'My Buddies'),
        members.length?h('ul',null,...members.map(member=>h('li',{key:member.id},
          h('div',null,h('b',null,member.name),h('span',{className:'buddy-status '+member.status},member.status==='accepted'?'Accepted':'Invited')),
          removing===member.id?h('div',{className:'buddy-reply-actions'},
            h('button',{onClick:()=>{nativeCommand('remove',member.id);setRemoving(null)}},'Confirm'),
            h('button',{onClick:()=>setRemoving(null)},'Cancel')):
            h('button',{onClick:()=>setRemoving(member.id),'aria-label':'Remove '+member.name},'Remove')))):h('p',null,'No buddies added yet.')),
      h('section',{className:'panel buddy-group'},
        h('h3',null,'Add a Buddy'),
        field('Buddy’s name',name,setName),
        field('Email',email,setEmail,{type:'email',autoCapitalize:'none',maxLength:254}),
        h('button',{className:'full',disabled:!haveName||!name.trim()||!email.includes('@')||buddy.busy,
          onClick:()=>{setCopied(false);nativeCommand('invite',ownName.trim(),{name:name.trim(),email:email.trim()})}},'Create Invitation'),
        buddy.invitationReady&&h(React.Fragment,null,
          action('Email Invite','emailInvite',undefined,false,'full'),
          h('button',{className:'full',onClick:()=>{nativeCommand('copyInvite');setCopied(true)}},copied?'Link Copied':'Copy Invite Link'),
          action('Show QR Code','qr',undefined,false,'full'))),
      !pending&&h('section',{className:'panel buddy-group'},
        h('h3',null,'Join an Invitation'),
        field('Invite link or code',code,setCode,{autoCapitalize:'none',maxLength:240}),
        h('button',{className:'full',disabled:!haveName||!code.trim()||buddy.busy,
          onClick:()=>nativeCommand('join',code.trim(),{name:ownName.trim()})},'Open Invite')),
      buddy.error&&h('p',{className:'resort-location-status',role:'status'},buddy.error),
      buddy.qrCode&&h(BuddyQR,{code:buddy.qrCode})));
}

function BuddyQR({code}) {
  const dialog=React.useRef(null);
  React.useLayoutEffect(()=>{dialog.current.showModal()},[]);
  return h('dialog',{className:'buddy-picker',ref:dialog,'aria-labelledby':'buddy-qr-title',onClose:()=>nativeCommand('dismissQR')},
    h(CloseButton,{className:'buddy-picker-close',label:'Close QR code',onClick:()=>dialog.current.close()}),
    h('h2',{id:'buddy-qr-title'},'Scan to Join'),
    h('img',{className:'buddy-qr',src:'data:image/png;base64,'+code,alt:'SlopeBuddy friendship invitation QR code'}),
    h('p',null,'Open Camera on your friend’s phone and scan this code.'));
}

function NativeProfile() {
  return h('div',null,title('Profile'),
    h('div',{className:'panel preferences'},h('div',{className:'line'},
      h('span',null,icon('phone'),'Recording device'),h('b',null,'iPhone'))));
}

function NativeRuns({native,day,findBuddies=false}) {
  const buddies=native?.buddy?.sharing?native.buddy.roster?.skiers||[]:[];
  const coordinate=native?.location||day?.runs[0]?.points[0]||buddies[0]?.location;
  const match=day?.match||native?.resort||(coordinate?{...coordinate,radius:1400,name:'Terrain Map'}:null);
  const resort=match?skiResorts[match.key]:skiResorts.sugar;
  const nativeMap={match,coordinate:native?.location,buddies,runs:day?.runs||[],findBuddies,
    officialMapDate:resort===skiResorts.sugar?native?.officialMapDate:undefined,
    officialMapFailed:native?.officialMapFailed};
  if(resort){
    return h(ResortRuns,{key:match?.key||resort.name,resort,day:day?.endedAt?day:undefined,detected:true,
      nativeMap:match?nativeMap:undefined});
  }
  return h('section',null,title('Trail Map & Runs',match.name),
    h('h3',{className:'terrain-map-title'},'Terrain Map'),
    h('figure',{className:'trail-map'},
      h(MapViewer,{label:'Terrain Map',rotatable:true,aspect:1.5},h(NativeTerrainImage,nativeMap)),
      h(NativeTerrainCredit)));
}

function NativeTerrainCredit({art}) {
  return h('figcaption',null,'Map data ',
    h('a',{href:'https://www.openstreetmap.org/copyright',target:'_blank',rel:'noopener'},'© OpenStreetMap contributors'),
    ' · Terrain ',art?h('a',{href:'https://registry.opendata.aws/terrain-tiles/',target:'_blank',rel:'noopener'},'Mapzen'):
      h('a',{href:'https://opentopomap.org/',target:'_blank',rel:'noopener'},'OpenTopoMap (CC BY-SA)'));
}

// Bounds used to generate the prototype's Sugar Mountain terrain artwork.
function sugarTerrainPoint(coordinate) {
  const mercator=latitude=>Math.asinh(Math.tan(latitude*Math.PI/180));
  return {
    x:(coordinate.longitude+81.879)/.024*400,
    y:(mercator(36.135)-mercator(coordinate.latitude))/(.024*Math.PI/180)*400,
  };
}

function NativeTerrainImage({match,coordinate,buddies=[],runs=[],art}) {
  const players=[...buddies.map(member=>member.location),...(coordinate?[coordinate]:[])];
  const insideSugar=point=>point.x>=0&&point.x<=400&&point.y>=0&&point.y<=266.667;
  if(art&&players.some(player=>!insideSugar(sugarTerrainPoint(player))))art=undefined;
  const tileMap=art?null:resortTerrain(match,coordinate||match);
  const project=art?sugarTerrainPoint:tileMap.point;
  const own=coordinate&&project(coordinate);
  const buddiesWithLocations=buddies.map(member=>({...member,...project(member.location)}));
  const visible=point=>point.x>=0&&point.x<=400&&point.y>=0&&point.y<=266.667;
  return h('div',{className:'terrain '+(art?'sugar-terrain':'resort-terrain-tiles'),role:'img','aria-label':'Terrain map of '+match.name},
    art?h('img',{src:art,alt:'',draggable:false,style:{aspectRatio:1.5}}):
      tileMap.images.map(tile=>h('img',{key:tile.url,src:tile.url,alt:'',draggable:false,style:tile.style})),
    h('svg',{viewBox:'0 0 400 266.667','aria-hidden':true},
      ...runs.filter(run=>run.points?.length>=2).map((run,index)=>{
        const line=run.points.map(project).map(point=>point.x+','+point.y).join(' ');
        return h('g',{key:index,fill:'none',strokeLinecap:'round',strokeLinejoin:'round'},
          h('polyline',{points:line,stroke:'white',strokeWidth:6}),
          h('polyline',{points:line,stroke:['#116abc','#7846b4','#e85813'][index%3],strokeWidth:3.5}));
      }),
      own&&visible(own)&&h('circle',{cx:own.x,cy:own.y,r:5,fill:'#076fc6',stroke:'#fff',strokeWidth:2}),
      ...buddiesWithLocations.filter(visible).map(member=>{
        const stale=Date.now()-member.location.time>90000;
        return h('g',{key:member.id,className:'buddy-marker'},
          h('circle',{cx:member.x,cy:member.y,r:6,fill:stale?'#8596a6':'#25f5ad',stroke:'#062842',strokeWidth:2}),
          h('text',{x:member.x,y:member.y-11,textAnchor:'middle',fontSize:13,fontWeight:800,fill:'#fff',
            stroke:'#062842',strokeWidth:2.8,paintOrder:'stroke'},member.name));
      })));
}
