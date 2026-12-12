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
        h('p',null,!buddy.sharing?'Your location is private.':
          !liveBuddyFix({time:buddy.sharedLocationTime})?'Your location will appear on Terrain Map once it’s shared.':
          native?.paused?'Recording is paused. Your location is still shared.':
          'Accepted members of your selected group who are sharing can see you on Terrain Map.'),
        groups.length>1&&h('label',{className:'buddy-native-field'},'Ski group',
          h('select',{value:buddy.selectedGroup||'',onChange:event=>nativeCommand('selectGroup',event.target.value)},
            ...groups.map(group=>h('option',{key:group.id,value:group.id},group.name+'’s group')))),
        action(buddy.sharing?'Stop Sharing':'Share My Location','sharing',buddy.sharing?'no':'yes',false,'full'),
        buddy.sharing&&h(BuddySafetyControls,{buddy})),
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

function BuddySafetyControls({buddy}) {
  const [selected,setSelected]=React.useState(null);
  const status=buddy.roster?.safety||'ok';
  const hasSharedFix=liveBuddyFix({time:buddy.sharedLocationTime});
  const unavailable=!hasSharedFix||!buddy.selectedGroup;
  return h('div',{className:'buddy-safety-controls'},
    h('h3',null,'My Status'),
    h('div',{className:'buddy-safety-options',role:'group','aria-label':'My status'},
      ...Object.entries(buddySafetyLabels).map(([key,label])=>h('button',{key,
        className:'buddy-safety-option '+key,'aria-pressed':status===key,disabled:unavailable||buddy.busy,
        onClick:()=>key==='ok'?nativeCommand('buddySafety',key):setSelected(key)},label))),
    unavailable&&h('p',{role:'status'},!buddy.selectedGroup?'Select a ski group to share your status.':
      'Waiting to share your GPS location.'),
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
  const runs=findBuddies?[]:day?.runs||[];
  const ownLocation=pastDay?null:native?.location;
  const coordinate=ownLocation||runs[0]?.segments[0]?.[0]||buddies[0]?.location;
  const match=(!findBuddies&&day?.match)||(!pastDay&&native?.resort)||
    (coordinate?{...coordinate,radius:1400,name:'Terrain Map'}:null);
  const resort=match?skiResorts[match.key]:skiResorts.sugar;
  const previousSugarDay=!!day?.endedAt&&match?.key==='sugar';
  React.useEffect(()=>{
    if(previousSugarDay)nativeCommand('retryMap');
  },[previousSugarDay]);
  if(findBuddies&&!match)return null;
  const features=[...runs.flatMap(run=>run.segments.flat()),...buddies.map(member=>member.location),
    ...(ownLocation?[ownLocation]:[])];
  const art=resort===skiResorts.sugar?resort.terrain:undefined;
  const alignment=terrainAlignment(match?.key,(findBuddies?native?.session:day)?.runs||[]);
  const nativeMap={match,coordinate:ownLocation,buddies,buddy:native?.buddy,runs,findBuddies,features,art,alignment,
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
      [-81.8630341,36.128828,287,752],[-81.8663118,36.127671,385,638],[-81.8734493,36.1276291,727,253],
      [-81.8594708,36.1298153,260,1005],[-81.8694397,36.1263795,272,499],[-81.8753775,36.1253325,528,153],
      [-81.8734083,36.1258782,530,371],[-81.8715094,36.1257605,611,398],[-81.8655542,36.1287158,427,716],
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
  const summit=longest?.segments[0]?.[0],base=longest?.segments.at(-1)?.at(-1);
  return summit&&base?{summit,base}:null;
}

function nativeOfficialProjection(key) {
  const map=officialMapCalibration[key];
  if(!map)return null;
  return location=>{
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

function nativeRunTracks(runs, project, scale=1) {
  return runs.map((run,index)=>{
    const tracks=[];
    for(const segment of run.segments){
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
    return h('g',{key:index,fill:'none',strokeLinecap:'round',strokeLinejoin:'round'},
      ...tracks.map((points,part)=>h('g',{key:part},
        h('polyline',{points:points.join(' '),stroke:'white',strokeWidth:6*scale}),
        h('polyline',{points:points.join(' '),stroke:['#116abc','#7846b4','#e85813'][index%3],strokeWidth:3.5*scale}))));
  });
}

function NativeTerrainImage({match,coordinate,buddies=[],buddy,runs=[],features=[],art,alignment}) {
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
  const project=tileMap.point;
  const own=coordinate&&project(coordinate);
  const buddiesWithLocations=buddies.map(member=>({...member,...project(member.location)}));
  const markers=placeBuddyCards(buddiesWithLocations.filter(insideTerrain),size.width,size.height);
  return h('div',{ref:surface,className:'terrain resort-terrain-tiles',role:'group','aria-label':'Terrain map of '+match.name},
    ...tileMap.images.map((tile,index)=>h('img',{key:index,src:tile.url,alt:'',draggable:false,style:tile.style})),
    art&&h('img',{src:art,alt:'',draggable:false,style:tileMap.mappedImage(
      {longitude:-81.879,latitude:36.135},{longitude:-81.855,latitude:36.135})}),
    h('svg',{viewBox:'0 0 400 266.667','aria-hidden':true},
      ...nativeRunTracks(runs,project),
      own&&insideTerrain(own)&&h('circle',{cx:own.x,cy:own.y,r:5,fill:'#076fc6',stroke:'#fff',strokeWidth:2})),
    ...markers.map(member=>h(BuddyPin,{key:member.id,member,ownLocation:coordinate,
      onFound:setFound,busy:buddy?.busy})),
    found&&h(BuddyFoundPrompt,{member:found,buddy,onClose:()=>setFound(null)}));
}
