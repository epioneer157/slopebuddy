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

function NativeBuddies({native,active}) {
  const buddy=native?.buddy;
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
    h(NativeRuns,{native,findBuddies:true}),
    !(buddy?.roster?.skiers?.length&&buddy.sharing)&&h('p',{className:'resort-location-status'},
      active&&buddy?.sharing?'Waiting for buddies to share their location in this group.':'Start a ski session and share your location to see your group on the map.'),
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
        action(buddy.sharing?'Stop Sharing':'Share My Location','sharing',buddy.sharing?'no':'yes',false,'full'),
        buddy.sharing&&h(BuddySafetyControls,{buddy,location:native?.location,paused:native?.paused})),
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
        field('Email (optional)',email,setEmail,{type:'email',autoCapitalize:'none',maxLength:254}),
        h('button',{className:'full',disabled:!haveName||!name.trim()||(!!email.trim()&&!email.includes('@'))||buddy.busy,
          onClick:()=>{setCopied(false);nativeCommand('invite',ownName.trim(),{name:name.trim(),email:email.trim()})}},'Create Invitation'),
        buddy.invitationReady&&h(React.Fragment,null,
          action('Text Invite','textInvite',undefined,false,'full'),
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
    h('p',null,'Scan with your iPhone’s Camera, then tap Join in SlopeBuddy.'));
}

const buddySafetyLabels={ok:'I’m okay',hurt:'I’m hurt',emergency:'Emergency'};

function BuddySafetyControls({buddy,location,paused}) {
  const [selected,setSelected]=React.useState(null);
  const status=buddy.roster?.safety||'ok';
  const hasFix=liveBuddyFix(location)&&location.accuracy>0&&location.accuracy<=45;
  const unavailable=paused||!hasFix||!buddy.selectedGroup;
  return h('div',{className:'buddy-safety-controls'},
    h('h3',null,'My Status'),
    h('div',{className:'buddy-safety-options',role:'group','aria-label':'My status'},
      ...Object.entries(buddySafetyLabels).map(([key,label])=>h('button',{key,
        className:'buddy-safety-option '+key,'aria-pressed':status===key,disabled:unavailable||buddy.busy,
        onClick:()=>key==='ok'?nativeCommand('buddySafety',key):setSelected(key)},label))),
    unavailable&&h('p',null,'Share a current GPS fix in a ski group to update your status.'),
    h('p',null,'Status alerts your ski group. In an emergency, contact ski patrol or call 911.'),
    selected&&h(BuddyMessageDialog,{title:buddySafetyLabels[selected],onClose:()=>setSelected(null)},
      h('p',null,'Share this status and your location with your ski group?'),
      h('button',{className:'hot full',onClick:()=>{nativeCommand('buddySafety',selected);setSelected(null)}},'Share Status')));
}

function BuddyMessageDialog({title,onClose,children}) {
  const dialog=React.useRef(null);
  const titleID=React.useId();
  React.useLayoutEffect(()=>{dialog.current.showModal()},[]);
  return h('dialog',{className:'buddy-picker buddy-message-dialog',ref:dialog,'aria-labelledby':titleID,
    onClose,onCancel:onClose?undefined:event=>event.preventDefault()},
    onClose&&h(CloseButton,{className:'buddy-picker-close',label:'Close message',onClick:()=>dialog.current.close()}),
    h('h2',{id:titleID},title),children);
}

function BuddyReceipt({buddy}) {
  const {incident,name}=buddy.roster.receipt;
  return h(BuddyMessageDialog,{title:'You’ve been found'},
    h('p',null,name+' found you. Help is on the way.'),
    h('button',{className:'hot full',disabled:buddy.busy,onClick:()=>nativeCommand('buddyDismiss',incident)},'OK'),
    buddy.error&&h('p',{role:'status'},buddy.error));
}

function BuddyFoundPrompt({member,buddy,onClose}) {
  const current=buddy.roster.skiers.find(skier=>skier.id===member.id&&skier.incident===member.incident);
  if(current?.foundBy)return h(BuddyMessageDialog,{title:'Found You',onClose},
    h('p',null,'Alert acknowledged by '+current.foundBy+'.'));
  return h(BuddyMessageDialog,{title:'Found You',onClose},
    h('p',null,'Send '+member.name+' a message that you found them and help is on the way.'),
    h('button',{className:'hot full',disabled:!current||buddy.busy,
      onClick:()=>nativeCommand('buddyFound',member.id,{incident:member.incident})},'Send Found You'),
    !current&&h('p',{role:'status'},'This alert is no longer on the map.'),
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

function NativeProfile() {
  return h('div',null,title('Profile'),
    h('div',{className:'panel preferences'},h('div',{className:'line'},
      h('span',null,icon('phone'),'Recording device'),h('b',null,'iPhone'))));
}

function NativeRuns({native,day,findBuddies=false}) {
  const pastDay=!findBuddies&&!!day?.endedAt;
  const buddies=!pastDay&&native?.buddy?.sharing?native.buddy.roster?.skiers||[]:[];
  const demoDay=day||native?.session;
  const example=demoDay?.mode==='demo'&&Boolean(demoDay.runs?.length);
  const runs=findBuddies?(example?demoDay.runs:[]):day?.runs||[];
  const ownLocation=pastDay?null:native?.location;
  const coordinate=ownLocation||runs[0]?.segments?.[0]?.[0]||runs[0]?.points?.[0]||buddies[0]?.location;
  const match=(!findBuddies&&day?.match)||(!pastDay&&native?.resort)||
    (!native?.previewResort&&coordinate?{...coordinate,radius:1400,name:'Terrain Map'}:null);
  const resort=match?skiResorts[match.key]:skiResorts[native?.previewResort||'sugar'];
  if(findBuddies&&!match)return null;
  const art=resort===skiResorts.sugar?resort.terrain:undefined;
  const nativeMap={match,coordinate:ownLocation,buddies,buddy:native?.buddy,runs,findBuddies,art,
    previewTrack:!findBuddies&&day?.track,sessionId:native?.session?.id,mapRevision:native?.mapRevision,example,
    officialMapDate:resort===skiResorts.sugar?native?.officialMapDate:undefined,
    officialMapFailed:native?.officialMapFailed};
  if(resort){
    return h(ResortRuns,{key:match?.key||resort.name,resort,day:day?.endedAt?day:undefined,detected:true,
      nativeMap:match?nativeMap:undefined});
  }
  return h('section',null,!findBuddies&&title('Trail Map & Runs',match.name),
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

function NativeTerrainImage({match,coordinate,buddies=[],buddy,runs=[],art}) {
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
  const players=[...buddies.map(member=>member.location),...(coordinate?[coordinate]:[])];
  const insideSugar=point=>point.x>=0&&point.x<=400&&point.y>=0&&point.y<=266.667;
  if(art&&players.some(player=>!insideSugar(sugarTerrainPoint(player))))art=undefined;
  const tileMap=art?null:resortTerrain(match,coordinate||match);
  const project=art?sugarTerrainPoint:tileMap.point;
  const own=coordinate&&project(coordinate);
  const buddiesWithLocations=buddies.map(member=>({...member,...project(member.location)}));
  const visible=point=>point.x>=0&&point.x<=400&&point.y>=0&&point.y<=266.667;
  const markers=placeBuddyCards(buddiesWithLocations.filter(visible),size.width,size.height);
  return h('div',{ref:surface,className:'terrain '+(art?'sugar-terrain':'resort-terrain-tiles'),role:'group','aria-label':'Terrain map of '+match.name},
    art?h('img',{src:art,alt:'',draggable:false,style:{aspectRatio:1.5}}):
      tileMap.images.map(tile=>h('img',{key:tile.url,src:tile.url,alt:'',draggable:false,style:tile.style})),
    h('svg',{viewBox:'0 0 400 266.667','aria-hidden':true},
      ...runs.filter(run=>run.points?.length>=2).map((run,index)=>{
        const line=run.points.map(project).map(point=>point.x+','+point.y).join(' ');
        return h('g',{key:index,fill:'none',strokeLinecap:'round',strokeLinejoin:'round'},
          h('polyline',{points:line,stroke:'white',strokeWidth:6}),
          h('polyline',{points:line,stroke:['#116abc','#7846b4','#e85813'][index%3],strokeWidth:3.5}));
      }),
      own&&visible(own)&&h('circle',{cx:own.x,cy:own.y,r:5,fill:'#076fc6',stroke:'#fff',strokeWidth:2})),
    ...markers.map(member=>h(BuddyPin,{key:member.id,member,ownLocation:coordinate,
      onFound:setFound,busy:buddy?.busy})),
    found&&h(BuddyFoundPrompt,{member:found,buddy,onClose:()=>setFound(null)}));
}
