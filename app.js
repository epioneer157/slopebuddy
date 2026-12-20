const PROTOTYPE_VERSION='0.8.8-plus-preview';
async function refreshPrototype(force){
 if(force&&!window.confirm('Clear downloaded app files and reload? Ski history and preferences will be kept.'))return;
 try{
  if(force){
   if('serviceWorker' in navigator){const regs=await navigator.serviceWorker.getRegistrations();await Promise.all(regs.filter(r=>r.scope===new URL('./',location.href).href).map(r=>r.unregister()));}
   if('caches' in window){const keys=await caches.keys();await Promise.all(keys.filter(k=>k.startsWith('slope-')&&k!==resortMapCache).map(k=>caches.delete(k)));}
  }else if('serviceWorker' in navigator){const reg=await navigator.serviceWorker.getRegistration();if(reg)await reg.update().catch(()=>{});}
 }catch(e){alert('Could not fully clear or update app files. A reload will still be attempted.');}
 const url=new URL(location.href);url.searchParams.set('refresh',Date.now().toString());location.replace(url.href);
}
const h=React.createElement;
const iconPaths = {
  play: 'M8 5l12 7-12 7z',
  stop: 'M6 6h12v12H6z',
  phone: 'M8 2h8a2 2 0 012 2v16a2 2 0 01-2 2H8a2 2 0 01-2-2V4a2 2 0 012-2zm3 17h2',
  next: 'M9 5l7 7-7 7',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  reset: 'M4 11a8 8 0 1 1 2.4 6M4 5v6h6',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z',
  close: 'M6 6l12 12M18 6 6 18',
  skier: 'M17 4a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0zM4 16l6-2 2-4m-5 0 4-3 4 4 4-1m-7 0 4 5-3 4M2 20l18 2 2-2M4 13l17 5',
  session: 'M10.7 3.5 2.4 20.3h16.8L10.7 3.5ZM6.6 12.3l2.1 2.1 2.5-2.3h3.9M17 6.2l5.9 14.1h-1.5',
  speed: 'M4 18a9 9 0 1116 0m-8-5 4-5m-4 5h.01',
  bars: 'M4 20v-5h3v5zm6 0V9h3v11zm6 0V4h3v16z',
  pin: 'M19 9c0 5-7 11-7 11S5 14 5 9a7 7 0 1114 0zm-7-2a2 2 0 100 4 2 2 0 000-4z',
  route: 'M8 4h7a4 4 0 0 1 0 8H9a4 4 0 0 0 0 8h7 M8 4a2 2 0 1 0-4 0 2 2 0 1 0 4 0 M20 20a2 2 0 1 0-4 0 2 2 0 1 0 4 0',
  clock: 'M12 22a10 10 0 100-20 10 10 0 000 20zm0-16v6l4 2',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zm-7 9v-2a5 5 0 015-5h4a5 5 0 015 5v2',
  buddies: 'M9 11a3 3 0 100-6 3 3 0 000 6zm-6 9v-2a4 4 0 014-4h4a4 4 0 014 4v2m1-15a3 3 0 010 6m2 3a4 4 0 013 4v2',
  plus: 'M12 5v14M5 12h14',
  qr: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM21 14v3m-7 4h3m4-4v4',
  share: 'M12 15V3m-4 4 4-4 4 4M7 10H4v11h16V10h-3',
  back: 'M15 5l-7 7 7 7',
  mountain: 'M2 20L9 8l4 6 4-10 5 16M7 12l2 2 2-2m4-3 2 2 2-2',
  flag: 'M5 22V3m0 1c5-4 8 4 14 0v10c-6 4-9-4-14 0',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4',
  alert:'M12 3 2 20h20L12 3zm0 6v4m0 3v.01',
  eye:'M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6zm13 0a3 3 0 1 0-6 0 3 3 0 0 0 6 0z',
  eyeOff:'m3 3 18 18M10 6a14 14 0 0 1 2 0c6.4 0 10 6 10 6a17 17 0 0 1-3 3.3M6.1 7.4A17 17 0 0 0 2 12s3.6 6 10 6a12 12 0 0 0 4.6-.9M9 12a3 3 0 0 0 3 3'
};

function icon(name) {
  return h('svg', {
    viewBox:'0 0 24 24', fill:['play','stop','bars'].includes(name)?'currentColor':'none',
    stroke:'currentColor', strokeWidth:2, strokeLinecap:'round', strokeLinejoin:'round', 'aria-hidden':true,
  }, h('path',{d:iconPaths[name]}));
}

function CloseButton({label='Close',onClick,className='',autoFocus=false,disabled=false}) {
  return h('button',{type:'button',className:'close-button '+className,
    'aria-label':label,onClick,autoFocus,disabled},icon('close'));
}

function brand(onClick) {
  return h('div',{className:'brand','aria-label':'Slope Buddy',onClick},
    h('svg',{viewBox:'0 0 128 31','aria-hidden':true},
      h('path',{fill:'currentColor',d:'M3 28 38 8l16 7L78 1l47 27-34-11-9 4-6-12-26 15-14-8z'})),
    h('span',null,'Slope'),h('em',null,'Buddy'));
}

function SnowballMascot({status='ok'}={}) {
  const hurt=status==='hurt',emergency=status==='emergency',distressed=hurt||emergency;
  const ink='#153c60';
  return h('svg',{className:'snowball-mascot'+(distressed?' '+status:''),viewBox:'0 0 52 52','aria-hidden':true},
    h('path',{d:'M26 6c6 0 10 2 13 7 6 3 8 8 7 14 1 5-3 11-8 14-5 5-13 6-19 3C11 43 5 37 6 30c-2-6 1-12 6-15 3-6 8-8 14-9z',
      fill:'#d6efff',stroke:ink,strokeWidth:2.4,strokeLinejoin:'round'}),
    h('path',{d:'M26 8c6 0 10 3 12 7 5 2 7 7 5 12-1 7-8 12-16 12-9 0-16-5-18-12-1-5 2-9 5-11 2-5 6-7 12-8z',fill:'#fff'}),
    hurt&&h('g',null,
      h('path',{d:'M9 16Q26 12 43 16L45 21Q26 18 7 21Z',
        fill:'#e6f0f6',stroke:'#628298',strokeWidth:1.3,strokeLinejoin:'round'}),
      h('rect',{x:20,y:13,width:12,height:9,rx:2,fill:'#fff',stroke:'#628298',strokeWidth:1}),
      h('path',{d:'M12 16v4m4-5v4m20-4v4m4-3v4',fill:'none',stroke:'#b0c7d5',strokeWidth:.85})),
    emergency?h('g',null,
      h('path',{d:'M15 23l6-3m8 0 6 3',stroke:ink,strokeWidth:1.85,strokeLinecap:'round'}),
      h('ellipse',{cx:20,cy:27,rx:2.6,ry:3.3,fill:ink}),h('ellipse',{cx:32,cy:27,rx:2.6,ry:3.3,fill:ink}),
      h('ellipse',{cx:26,cy:35,rx:3.5,ry:4.5,fill:ink})):
    hurt?h('g',null,
      h('circle',{cx:20,cy:27,r:2,fill:ink}),h('circle',{cx:32,cy:27,r:2,fill:ink}),
      h('path',{d:'M23 35q3-4 6 0',fill:'none',stroke:ink,strokeWidth:1.7,strokeLinecap:'round'})):
    h('g',null,
      h('circle',{cx:20,cy:25,r:2,fill:ink}),h('circle',{cx:32,cy:25,r:2,fill:ink}),
      h('circle',{cx:16,cy:30,r:2.5,fill:'#ffc1ae'}),h('circle',{cx:36,cy:30,r:2.5,fill:'#ffc1ae'}),
      h('path',{d:'M23 31q3 5 6 0M45 6v6m-3-3h6M3 39v5m-2-3h5',fill:'none',stroke:ink,
        strokeWidth:1.7,strokeLinecap:'round'})),
    distressed&&h('g',{'data-alert-badge':status,transform:emergency?'translate(29 0) scale(1.08)':'translate(34 33) scale(.79)'},
      h('path',{d:'M10 2L20 19H0Z',fill:emergency?'#c31b2e':'#e77812',stroke:'#fff',strokeWidth:2,strokeLinejoin:'round'}),
      h('path',{d:'M10 7v5m0 3v.1',stroke:'#fff',strokeWidth:2.4,strokeLinecap:'round'})));
}

function FeedbackCard({text,onClose}) {
  return h('div',{className:'feedback-card',role:'status'},
    h(SnowballMascot),h('p',null,text),
    onClose&&h(CloseButton,{label:'Dismiss message',className:'feedback-close',onClick:onClose}));
}

function AppFeedback({profile,profileRevision,history,historyCount,buddy,message}) {
  const [current,setCurrent]=React.useState(null);
  const previous=React.useRef({});
  const serial=React.useRef(0);
  const timeout=React.useRef(null);
  React.useEffect(()=>{
    const next={profile:profile?profileRevision+':'+profile:'',history:history?historyCount+':'+history:'',buddy,message};
    const changed=[['profile',profile],['history',history],['buddy',buddy],['message',message]]
      .filter(([key,text])=>text&&next[key]!==previous.current[key]);
    previous.current=next;
    const latest=changed.at(-1);
    if(!latest)return;
    clearTimeout(timeout.current);
    setCurrent({text:latest[1],id:++serial.current});
    timeout.current=setTimeout(()=>setCurrent(null),5500);
  },[profile,profileRevision,history,historyCount,buddy,message]);
  React.useEffect(()=>()=>clearTimeout(timeout.current),[]);
  return current&&h('div',{className:'feedback-stack',key:current.id},
    h(FeedbackCard,{text:current.text,onClose:()=>{clearTimeout(timeout.current);setCurrent(null)}}));
}

function title(text, detail) {
  return h('div',{className:'screen-title'},h('h2',null,text),detail&&h('p',null,detail));
}

function tile(label, value, symbol) {
  return h('div',{className:'stat',key:label},icon(symbol),
    h('div',null,h('small',null,label),h('b',null,value)));
}

function trailMap(runs,buddies,selected=null) {
  return h('figure',{className:'trail-map'},
    h(MapViewer,{label:'Terrain Map',rotatable:true,aspect:1.5},h('div',{className:'terrain'},
      h('img',{src:'trail-terrain.webp',alt:'Illustrated snowy ski terrain'}),
      h('svg',{viewBox:'0 0 300 200','aria-hidden':true},
        ...runs.slice(0,12).map((run,i,shown)=>{
          const route='M'+(224-i*5)+' '+(32+i*3)+' Q'+(245-i*7)+' 69 '+(172-i*3)+' 85 T'+(146-i*6)+' 132 T'+(56+i*4)+' 173';
          const latest=i===shown.length-1;
          return h('g',{key:i,fill:'none',strokeLinecap:'round',opacity:selected===null||selected===i?1:.15},
            h('path',{d:route,stroke:'white',strokeWidth:6.5}),
            h('path',{d:route,stroke:latest?'#f86b08':'#0877d9',strokeWidth:3.2}),
            latest&&h('circle',{cx:224-i*5,cy:32+i*3,r:5,fill:'#ff7709',stroke:'white',strokeWidth:2}),
            latest&&h('circle',{cx:56+i*4,cy:173,r:5,fill:'#20aa70',stroke:'white',strokeWidth:2}));
        }),...buddyMapMarkers({buddies,width:300,height:200})))),
    h('figcaption',null,'Illustrated terrain · simulated routes'));
}

const mapFit={zoom:1,x:0,y:0,angle:0};
const mapMaxZoom=4;
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));

function constrainMap(position,window,layer) {
  const {zoom,angle}=position;
  const width=layer.offsetWidth,height=layer.offsetHeight;
  const cos=Math.abs(Math.cos(angle)),sin=Math.abs(Math.sin(angle));
  const maxX=Math.max(0,((width*cos+height*sin)*zoom-window.clientWidth)/(2*width));
  const maxY=Math.max(0,((width*sin+height*cos)*zoom-window.clientHeight)/(2*height));
  return {...position,x:clamp(position.x,-maxX,maxX),y:clamp(position.y,-maxY,maxY)};
}

function MapViewer({children,label,rotatable,aspect,controls}) {
  const [position,setPosition]=React.useState(mapFit);
  const [fullScreen,setFullScreen]=React.useState(false);
  const current=React.useRef(mapFit);
  const viewport=React.useRef(null);
  const layer=React.useRef(null);
  const dialog=React.useRef(null);
  const fullScreenButton=React.useRef(null);
  const fingers=React.useRef(new Map());
  const tap=React.useRef(null);
  const wasFullScreen=React.useRef(false);

  React.useLayoutEffect(()=>{
    if(fullScreen)dialog.current.showModal();
    else if(wasFullScreen.current)fullScreenButton.current.focus();
    wasFullScreen.current=fullScreen;
    fingers.current.clear();
    tap.current=null;
    const observer=new ResizeObserver(()=>{
      if(!layer.current?.offsetWidth||!layer.current.offsetHeight)return;
      const next=constrainMap(current.current,viewport.current,layer.current);
      if(next.x!==current.current.x||next.y!==current.current.y){
        current.current=next;
        setPosition(next);
      }
    });
    observer.observe(viewport.current);
    observer.observe(layer.current);
    return()=>observer.disconnect();
  },[fullScreen]);

  function update(next) {
    current.current=constrainMap(next,viewport.current,layer.current);
    setPosition(current.current);
  }

  function transform(zoom,turn,from,to) {
    const previous=current.current;
    const width=layer.current.offsetWidth,height=layer.current.offsetHeight;
    if(!width||!height)return;
    const nextZoom=clamp(zoom,1,mapMaxZoom);
    const ratio=nextZoom/previous.zoom;
    const cos=Math.cos(turn),sin=Math.sin(turn);
    // Keep the point under the gesture midpoint anchored while scaling and rotating.
    const x=(from.x-previous.x*width)*ratio;
    const y=(from.y-previous.y*height)*ratio;
    const angle=previous.angle+turn;
    update({zoom:nextZoom,angle:Math.atan2(Math.sin(angle),Math.cos(angle)),
      x:(to.x-x*cos+y*sin)/width,y:(to.y-x*sin-y*cos)/height});
  }

  function pointerDown(event) {
    if(event.button!==0||event.target.closest('button'))return;
    const point={x:event.clientX,y:event.clientY};
    tap.current=!fullScreen&&fingers.current.size===0?{id:event.pointerId,...point}:null;
    fingers.current.set(event.pointerId,point);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function measure(bounds) {
    const [first,second=first]=fingers.current.values();
    const dx=second.x-first.x,dy=second.y-first.y;
    return {
      x:(first.x+second.x)/2-bounds.left-bounds.width/2,
      y:(first.y+second.y)/2-bounds.top-bounds.height/2,
      distance:Math.max(1,Math.hypot(dx,dy)),angle:Math.atan2(dy,dx),
    };
  }

  function pointerMove(event) {
    if(!fingers.current.has(event.pointerId))return;
    if(tap.current&&Math.hypot(event.clientX-tap.current.x,event.clientY-tap.current.y)>8)tap.current=null;
    const bounds=event.currentTarget.getBoundingClientRect();
    const before=measure(bounds);
    fingers.current.set(event.pointerId,{x:event.clientX,y:event.clientY});
    const after=measure(bounds);
    transform(current.current.zoom*after.distance/before.distance,
      rotatable?after.angle-before.angle:0,before,after);
  }

  function pointerEnd(event) {
    fingers.current.delete(event.pointerId);
    if(tap.current?.id===event.pointerId)tap.current=null;
  }

  function pointerUp(event) {
    const start=tap.current;
    const open=start?.id===event.pointerId&&Math.hypot(event.clientX-start.x,event.clientY-start.y)<=8;
    pointerEnd(event);
    if(open)setFullScreen(true);
  }

  const adjusted=position.zoom>1||Math.abs(position.angle)>.001;
  const map=h('div',{className:'terrain-window',ref:viewport,'data-adjusted':adjusted,
    onPointerDown:pointerDown,onPointerMove:pointerMove,onPointerUp:pointerUp,
    onPointerCancel:pointerEnd,onLostPointerCapture:pointerEnd},
    h('div',{className:'terrain-layer',ref:layer,style:{
      '--map-aspect':aspect,
      transform:'translate('+position.x*100+'%, '+position.y*100+'%) rotate('+position.angle+'rad) scale('+position.zoom+')',
    }},children));
  const reset=h('button',{type:'button',className:'close-button map-reset-overlay',
    'aria-label':'Reset map view',onClick:()=>update(mapFit)},icon('reset'));
  return fullScreen?h('dialog',{className:'map-dialog',ref:dialog,'aria-label':label,onClose:event=>{if(event.target===dialog.current)setFullScreen(false)}},
    map,
    h(CloseButton,{label:'Close full-screen map',className:'map-close',autoFocus:true,onClick:()=>dialog.current.close()}),
    reset,controls):
    h('div',{className:'map-preview'},map,reset,controls,
      h('button',{type:'button',className:'map-expand close-button',ref:fullScreenButton,
        'aria-label':'Expand map',onClick:()=>setFullScreen(true)},icon('expand')));
}

function ResortRuns({resort,day,detected=false,buddies,nativeMap,historyPlayback=false,embedded=false}) {
  const aligned=resort===skiResorts.sugar||resort===skiResorts.beech;
  const [view,setView]=React.useState(resort.official&&!nativeMap?.findBuddies&&!aligned?'official':'terrain');
  const [selected,setSelected]=React.useState(null);
  const [officialUnavailable,setOfficialUnavailable]=React.useState(false);
  const [found,setFound]=React.useState(null);
  const visibleTerrain=nativeMap;
  const runs=detected?[]:resort.runs;
  if(aligned){
    const beech=resort===skiResorts.beech;
    const sampleSegments=selected?(beech?beechPreviewRun.segments:sugarExampleTracks[selected]||[]):[];
    const savedSegments=historyPlayback?panoramaSegments(day):[];
    const segments=savedSegments.length?savedSegments:nativeMap?.previewTrack?.length?nativeMap.previewTrack:
      nativeMap?.runs?.length?nativeMap.runs.flatMap(run=>run.segments||(run.points?[run.points]:[])):sampleSegments;
    return h('section',{className:'sugar-demo'},
      !embedded&&!nativeMap?.findBuddies&&title('Trail Map & Runs',resort.name),
      !embedded&&day&&h('p',{className:'history-detail-date'},historyDate(day)),
    !embedded&&day&&h(RunMetrics,metricsForSession(day)),
      h(SugarPanorama,{resort:beech?'beech':'sugar',segments,fix:nativeMap?.sessionId?nativeMap.coordinate:null,
        sourceId:day?.id||nativeMap?.sessionId||selected||'overview',buddies:nativeMap?.buddies,
        revision:nativeMap?.mapRevision,example:!!nativeMap?.example&&!historyPlayback,historyPlayback,allowSample:!day&&!nativeMap?.sessionId&&!nativeMap?.findBuddies}),
      ...((nativeMap?.findBuddies&&nativeMap.buddies||[]).filter(person=>person.incident&&!person.foundBy).map(person=>
        h('button',{key:person.id,className:'full',onClick:()=>setFound(person)},'Found You · '+person.name))),
      found&&h(BuddyFoundPrompt,{member:found,buddy:nativeMap.buddy,onClose:()=>setFound(null)}),
      runs.length>0&&h('h3',null,'Sample Runs'),
      runs.length>0&&h('div',{className:'run-list sugar-run-list'},...runs.map(run=>
        h('button',{className:'run sugar-run',key:run.name,'aria-pressed':selected===run.name,
          onClick:()=>setSelected(selected===run.name?null:run.name)},
          h('b',null,run.name),h('span',null,run.distance),h('span',null,run.speed)))));
  }
  const needsNativeSugar=!!nativeMap&&resort===skiResorts.sugar;
  const officialSource=needsNativeSugar?(nativeMap.officialMapDate?'sugar-official.jpg':undefined):resort.official;
  const ordered=selected===null?runs:[...runs.filter(run=>run.name!==selected),runs.find(run=>run.name===selected)];
  const official=view==='official';
  const [width,height]=official?resort.dimensions:[400,266.667];
  const mapAlt=official?resort.name+' official trail map':'Terrain map of '+resort.name;
  const officialProjection=official&&nativeMap&&typeof nativeOfficialProjection==='function'?nativeOfficialProjection(nativeMap.match.key):null;
  const map=!official&&visibleTerrain?h(NativeTerrainImage,visibleTerrain):h('div',{className:'terrain sugar-terrain'},
    h('img',{key:official?officialSource:view,src:official?officialSource:resort.terrain,alt:mapAlt,draggable:false,
      style:{aspectRatio:width+'/'+height},referrerPolicy:official?'no-referrer':undefined,
      onError:official?()=>{discardResortMap(resort.official);setOfficialUnavailable(true);setView('terrain')}:undefined}),
    h('svg',{viewBox:'0 0 '+width+' '+height,'aria-hidden':true},
      ...(officialProjection?nativeRunTracks(nativeMap.runs,officialProjection,width/400,nativeMap.focusRun):[]),
      ...ordered.map(run=>{
        const track=official?run.officialPoints:run.points;
        const [startX,startY]=track[0];
        const [endX,endY]=track.at(-1);
        const points=track.map(([x,y])=>x+','+y).join(' ');
        const scale=width/400;
        return h('g',{key:run.name,fill:'none',strokeLinecap:'round',strokeLinejoin:'round',
          opacity:selected!==null&&selected!==run.name?0.35:1},
          h('polyline',{points,stroke:'white',strokeWidth:6*scale}),
          h('polyline',{points,stroke:run.color,strokeWidth:3.5*scale}),
          h('circle',{cx:startX,cy:startY,r:4.5*scale,fill:'white',stroke:run.color,strokeWidth:2.5*scale}),
          h('circle',{cx:endX,cy:endY,r:4.5*scale,fill:run.color,stroke:'white',strokeWidth:2*scale}));
      }),...buddyMapMarkers({buddies,width,height,tracks:resort.runs,official})));
  return h('section',{className:'sugar-demo'},
    !embedded&&!nativeMap?.findBuddies&&title('Trail Map & Runs',resort.name+(detected?'':' · '+runs.length+' simulated runs')),
    !embedded&&day&&h('p',{className:'history-detail-date'},historyDate(day)),
    !embedded&&day&&h(RunMetrics,metricsForSession(day)),
    !aligned&&h('div',{className:'map-toggle',role:'group','aria-label':'Map view'},
      ...[['official','Official Trail Map'],['terrain','Terrain Map']].filter(([key])=>key!=='official'||(resort.official&&!officialUnavailable)).map(([key,label])=>
        h('button',{key,onClick:()=>setView(key),'aria-pressed':view===key},label))),
    official&&nativeMap?.findBuddies&&h('p',{className:'resort-location-status'},'Live buddy locations are on Terrain Map.'),
    official&&nativeMap?.officialMapDate&&h('p',{className:'resort-location-status'},
      'Official map downloaded '+new Date(nativeMap.officialMapDate).toLocaleString()),
    officialUnavailable&&h('p',{className:'resort-location-status',role:'status'},'The official map could not load. Showing Terrain Map.'),
    official&&!officialSource?h('div',{className:'panel'},
      h('p',{className:'resort-location-status',role:'status'},nativeMap.officialMapFailed?
        'The official map could not download.':'Downloading the official trail map…'),
      nativeMap.officialMapFailed&&h('button',{className:'full',onClick:()=>nativeCommand('retryMap')},'Retry download')):
    h('figure',{className:'trail-map'},
      h(MapViewer,{key:view,label:official?'Official Trail Map':'Terrain Map',
        rotatable:!official,aspect:width/height},map),
      official?h('figcaption',null,nativeMap?.runs.length?
        (officialProjection?'Approximate GPS overlay · ':'Recorded routes are on Terrain Map · '):
        detected?'Official map · ':'Simulated tracks traced on the illustration · ',
        h('a',{href:resort.source,target:'_blank',rel:'noopener'},resort.name)):
      nativeMap?h(NativeTerrainCredit,{art:nativeMap.art}):
      h('figcaption',null,detected?'Map data ':'Simulated tracks · Map data ',
        h('a',{href:'https://www.openstreetmap.org/copyright'},'© OpenStreetMap contributors'),
        ' · Terrain ',
        h('a',{href:'https://registry.opendata.aws/terrain-tiles/'},'Mapzen'))),
    runs.length>0&&h('h3',null,'Previous Runs'),
    runs.length>0&&h('div',{className:'run-list sugar-run-list'},
      ...runs.map(run=>h('button',{className:'run sugar-run',key:run.name,
        'aria-pressed':selected===run.name,onClick:()=>setSelected(selected===run.name?null:run.name)},
        h('span',{className:'run-swatch',style:{background:run.color},'aria-hidden':true}),
        h('b',null,run.name),h('span',null,run.distance),h('span',null,run.speed)))));
}

function DetectedTerrain({match,coords,buddies}) {
  const {images,marker}=resortTerrain(match,coords||match);
  const [tileError,setTileError]=React.useState(false);
  return h('section',null,
    title('Trail Map & Runs',match.name),
    h('h3',{className:'terrain-map-title'},'Terrain Map'),
    h('figure',{className:'trail-map'},
      h(MapViewer,{label:'Terrain Map',rotatable:true,aspect:1.5},
        h('div',{className:'terrain resort-terrain-tiles',role:'img','aria-label':'Terrain map of '+match.name},
          ...images.map(tile=>h('img',{key:tile.url,src:tile.url,alt:'',draggable:false,style:tile.style,
            onError:()=>{discardResortMap(tile.url);setTileError(true)}})),
          h('svg',{viewBox:'0 0 400 266.667','aria-hidden':true},
            coords&&h('circle',{cx:marker.x,cy:marker.y,r:5,fill:'#076fc6',stroke:'white',strokeWidth:2}),
            ...buddyMapMarkers({buddies,width:400,height:266.667})))),
      h('figcaption',null,
        h('a',{href:'https://www.openstreetmap.org/copyright'},'© OpenStreetMap contributors'),
        ' · ',
        h('a',{href:'https://opentopomap.org/'},'OpenTopoMap'),
        ' (CC BY-SA)')),
    tileError&&h('p',{className:'resort-location-status',role:'status'},'Some terrain tiles could not load.'));
}

function useResortLocation(openRuns,nativeUI) {
  const [result,setResult]=React.useState({status:'idle'});
  const pending=React.useRef(false);
  const lastLookup=React.useRef(0);
  const locate=React.useCallback(async automatic=>{
    if(pending.current||(automatic&&Date.now()-lastLookup.current<30000))return;
    if(!navigator.geolocation){setResult({status:'unavailable'});return}
    pending.current=true;
    lastLookup.current=Date.now();
    setResult({status:'loading'});
    try{
      const {coords:position}=await new Promise((resolve,reject)=>{
        navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:12000,maximumAge:5000});
      });
      try{localStorage.setItem('slope-location-enabled','true')}catch{}
      const {latitude,longitude,accuracy}=position;
      if(!Number.isFinite(accuracy)||accuracy>1800){setResult({status:'imprecise'});return}
      const coords={latitude,longitude,accuracy};
      const matches=await findNearbyResorts(coords);
      if(!matches.length){setResult({status:'none'});return}
      setResult(matches.length===1?{status:'matched',match:matches[0],coords}:{status:'ambiguous',matches,coords});
      openRuns();
    }catch(error){
      setResult({status:error.code===1?'denied':'unavailable'});
    }finally{
      pending.current=false;
    }
  },[openRuns]);

  React.useEffect(()=>{
    if(nativeUI)return;
    let active=true;
    async function locateIfGranted(){
      if(document.visibilityState!=='visible')return;
      let status;
      try{status=(await navigator.permissions?.query({name:'geolocation'}))?.state}catch{}
      if(active&&(status==='granted'||(!status&&load('slope-location-enabled',false))))locate(true);
    }
    locateIfGranted();
    document.addEventListener('visibilitychange',locateIfGranted);
    return()=>{active=false;document.removeEventListener('visibilitychange',locateIfGranted)};
  },[locate,nativeUI]);

  function choose(match) {
    setResult({status:'matched',match,coords:result.coords});
  }
  return {result,locate,choose};
}

function ResortLocationControls({lookup}) {
  const {result,locate,choose}=lookup;
  const messages={
    loading:'Finding your resort…',
    none:'No ski resort matched this location.',
    denied:'Location access is off. You can enable it in your browser settings.',
    unavailable:'Location or resort information is unavailable. Try again.',
    imprecise:'Your location is too imprecise to identify a resort. Try again.',
  };
  if(result.status==='ambiguous')return h('section',{className:'resort-location-panel'},
    h('h3',null,'Which resort are you at?'),
    h('div',{className:'resort-location-options'},
      ...result.matches.map(match=>h('button',{key:match.name,onClick:()=>choose(match)},match.name))));
  return h('div',{className:'resort-location-panel'},
    h('button',{className:'resort-location-button',disabled:result.status==='loading',onClick:()=>locate(false)},
      icon('pin'),result.status==='matched'?result.match.name:'Find my resort'),
    messages[result.status]&&h('p',{className:'resort-location-status',role:'status'},messages[result.status]));
}

const sessionKey=day=>day.id||day.endedAt;

function RunMetrics({days,runs,ft,mi,top}) {
  return h('div',{className:'stats '+(days==null?'session-stats':'season-stats'),role:'group','aria-label':'Ski metrics'},
    days!=null&&tile('Ski days',days,'calendar'),tile('Runs',runs,'flag'),
    tile('Vertical',Number.isFinite(ft)?Math.round(ft).toLocaleString()+' ft':'—','mountain'),
    tile('Distance',Number.isFinite(mi)?mi.toFixed(2)+' mi':'—','route'),
    days==null&&tile('Top Speed',Number.isFinite(top)?top.toFixed(1)+' mph':'—','speed'));
}

function metricsForSession(day) {
  if(day.example){
    const runs=skiResorts[day.resort]?.runs||[];
    const speeds=runs.map(run=>parseFloat(run.speed)).filter(Number.isFinite);
    return {runs:runs.length,mi:runs.reduce((distance,run)=>distance+(parseFloat(run.distance)||0),0),
      top:speeds.length?Math.max(...speeds):undefined};
  }
  return {runs:day.runs?.length||0,ft:day.ft,mi:day.mi,top:day.top};
}

function historyDate(day) {
  if(!day.endedAt)return day.date||'Date unavailable';
  const timeZone=day.resort?'America/New_York':undefined;
  const date=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone});
  const clock=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',timeZone});
  const end=new Date(day.endedAt);
  const range=day.startedAt?clock.format(new Date(day.startedAt))+'–'+clock.format(end):clock.format(end);
  return date.format(end)+' · '+range;
}

function HistoryThumbnail({resort}) {
  const terrain=resort?.terrain||'trail-terrain.webp';
  const [src,setSrc]=React.useState(resort?.thumbnail||terrain);
  return h('img',{className:'history-photo',src,alt:'',loading:'lazy',
    onError:src!==terrain?()=>setSrc(terrain):undefined});
}

function recordingDeviceLabel(native,device=navigator) {
  // The native bridge reports the real hardware idiom, independent of window size.
  // iPadOS can identify as Macintosh in browsers, so use touch capability too.
  const tablet=typeof native?.isTablet==='boolean'?native.isTablet:
    /iPad|Tablet|PlayBook|Silk/i.test(device.userAgent||'')||
    (/Macintosh/i.test(device.userAgent||'')&&device.maxTouchPoints>1)||
    (/Android/i.test(device.userAgent||'')&&!/Mobile/i.test(device.userAgent||''));
  return tablet?'Tablet Recording':'Phone Recording';
}

function speedGauge(speed) {
  const arc='M25 121a110 110 0 0 1 220 0';
  return h('div',{className:'speed-gauge'},
    h('svg',{viewBox:'0 0 270 135','aria-hidden':true},
      h('defs',null,h('linearGradient',{id:'gauge-orange',x2:'1',y2:'1'},
        h('stop',{offset:'0%',stopColor:'#ffac17'}),h('stop',{offset:'100%',stopColor:'#ff5305'}))),
      h('path',{d:arc,fill:'none',stroke:'#18537e',strokeWidth:17,strokeLinecap:'round'}),
      speed>0&&h('path',{d:arc,pathLength:100,fill:'none',stroke:'url(#gauge-orange)',strokeWidth:17,
        strokeLinecap:'round',strokeDasharray:Math.min(speed/50*100,100)+' 100'})),
    h('div',{className:'speed-reading'+(speed.toFixed(1)==='0.0'?' zero-speed':'')+(speed.toFixed(1).length>=5?' wide-speed':speed.toFixed(1).length===4?' double-speed':'')},h('strong',null,speed.toFixed(1)),h('small',null,'mph')));
}

const fresh=()=>({runs:[],mi:0,ft:0,top:0,sec:0,down:0,speed:0,alt:5300,current:null,bad:0});
const copy=x=>JSON.parse(JSON.stringify(x)), avg=x=>x.down?x.mi*3600/x.down:0, time=n=>Math.floor(n/3600)+':'+String(Math.floor(n/60)%60).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
function finish(d){if(d.current&&d.current.ft>=50&&d.current.sec>=15)d.runs.push(d.current);d.current=null}
function load(k,f){try{return JSON.parse(localStorage.getItem(k))??f}catch{return f}}
const init={d:fresh(),p:fresh(),active:false,paused:false,open:true,phase:'Skiing',rate:30,tab:'Session',auto:false,history:[],log:[]};
function reducer(s,a){let n=copy(s),d=n.d;const note=t=>{n.log=[t,...n.log].slice(0,8)},sync=()=>{if(n.open)n.p=copy(n.d)};
if(a.type==='start'){
  if(n.active)return s;
  n.d={...fresh(),startedAt:Date.now(),buddyPartyId:a.buddyPartyId};n.p=fresh();n.active=true;n.paused=false;n.open=true;
  n.tab=a.tab??'Session';n.phase='Skiing';
  note('Started on Phone');
}
if(a.type==='tick'){if(!n.active||n.paused||!n.open)return s;if(n.auto){if(d.alt<=4100)n.phase='Chairlift';if(d.alt>=5300)n.phase='Skiing'}d.sec+=n.rate;if(n.phase==='GPS error'){d.bad++;d.speed=0}else if(n.phase==='Skiing'){let v=Math.min(d.alt-4100,n.rate*9);if(v>0){let dt=v/9;d.speed=24+8*Math.sin(d.sec/17)+4*Math.cos(d.sec/9);let mi=d.speed*dt/3600;d.alt-=v;d.mi+=mi;d.ft+=v;d.top=Math.max(d.top,d.speed);d.down+=dt;if(!d.current)d.current={mi:0,ft:0,sec:0,top:0};d.current.mi+=mi;d.current.ft+=v;d.current.sec+=dt;d.current.top=Math.max(d.current.top,d.speed)}else d.speed=0}else{d.speed=0;if(n.phase==='Chairlift'){finish(d);d.alt=Math.min(5300,d.alt+n.rate*6)}}}
if(a.type==='end'){
  if(!n.active)return s;
  finish(d);d.speed=0;n.active=false;n.auto=false;n.paused=false;
  const endedAt=Date.now();
  n.history.unshift({...copy(d),endedAt,date:new Date(endedAt).toLocaleString()});
  n.tab='RunsDay';n.selected=sessionKey(n.history[0]);note('Session saved');
}
if(a.type==='set'){n[a.key]=a.value;if(a.key==='phase')n.auto=false}
if(a.type==='buddyParty')n.d.buddyPartyId=a.id;
if(a.type==='close'){
  n.open=!n.open;
  if(n.open){n.tab='Session';n.selected=null}
  note(n.open?'Phone reopened':'Phone closed; recording interrupted');
}
if(a.type==='history'){n.tab='RunsDay';n.selected=a.session;return n}
if(a.type==='set'&&a.key==='tab')n.selected=null;
sync();return n}
function App(){
  const [profileId,setProfileId]=React.useState(()=>{
    if(window.slopeNative)return 'native';
    try{
      const saved=sessionStorage.getItem('slope-prototype-profile');
      return buddyProfiles.some(profile=>profile.id===saved)?saved:'john';
    }catch{return 'john'}
  });
  function changeProfile(id) {
    try{sessionStorage.setItem('slope-prototype-profile',id)}catch{}
    setProfileId(id);
  }
  return h(SkiApp,{key:profileId,profileId,changeProfile});
}

// Cache the public mesh separately from private GPS tracks. All callers share one download.
const terrainLoads=new Map();
function terrainKey(match){
  if(!match||['marshall-hill','sugar','beech'].includes(match.key)||
     !Number.isFinite(match.longitude)||!Number.isFinite(match.latitude))return '';
  return match.longitude.toFixed(5)+','+match.latitude.toFixed(5);
}
function loadTerrain(service,id){
  if(terrainLoads.has(id))return terrainLoads.get(id);
  const key='terrain/v2/'+id,oldKey='terrain/v1/'+id;
  const valid=m=>m?.size?.[0]===193&&m.size[1]===193&&m.heights?.length===99332&&
    m.geography?.slice(0,2).map(v=>v.toFixed(5)).join(',')===id&&Number.isFinite(m.base);
  const load=(async()=>{
    try{
      const cached=JSON.parse(localStorage.getItem(key));
      if(valid(cached))return cached;
    }catch{}
    let model;
    try{
      const response=await fetch(service.replace(/\/$/,'')+'/'+key,{signal:AbortSignal.timeout(25000),credentials:'omit'});
      if(!response.ok)throw Error('Terrain unavailable');
      model=await response.json();
      if(!valid(model)||!model.sessionBoundary)throw Error('Invalid terrain model');
    }catch(error){
      // Existing installs can still record sessions during a worker rollout
      // or outage. The native fence is calculated offline, never from this response.
      try{const cached=JSON.parse(localStorage.getItem(oldKey));if(valid(cached))return cached}catch{}
      const response=await fetch(service.replace(/\/$/,'')+'/'+oldKey,{signal:AbortSignal.timeout(25000),credentials:'omit'});
      if(!response.ok)throw error;
      model=await response.json();if(!valid(model))throw Error('Invalid legacy terrain model');
      // Don't store an old payload in the new version's cache.
      return model;
    }
    try{
      const keys=Object.keys(localStorage).filter(k=>k.startsWith('terrain/v1/')||k.startsWith('terrain/v2/'));
      if(keys.length>=16)localStorage.removeItem(keys[0]);
      localStorage.setItem(key,JSON.stringify(model));
    }catch{}
    return model;
  })();
  terrainLoads.set(id,load);
  load.catch(()=>terrainLoads.delete(id));
  if(terrainLoads.size>16)terrainLoads.delete(terrainLoads.keys().next().value);
  return load;
}
function approvedViewerModel(model,paths){if(model.curated)return model;
  const category=d=>d==='novice'||d==='easy'?'easy':d==='intermediate'?'intermediate':d==='unknown'?'unknown':'advanced';
  const features=(paths?.runs||[]).filter(x=>x[2]?.length>=4).map(([name,d,flat])=>[name,category(d),Array.from({length:flat.length/2},(_,i)=>[flat[i*2],-flat[i*2+1]])]);
  const [minX,maxX,minZ,maxZ]=model.extent,n=model.size[0],packed=atob(model.heights);
  const elevation=(x,z)=>{const col=Math.min(n-1,Math.max(0,Math.round((x-minX)/(maxX-minX)*(n-1)))),row=Math.min(n-1,Math.max(0,Math.round((z-minZ)/(maxZ-minZ)*(n-1)))),i=(row*n+col)*2;return (packed.charCodeAt(i)+packed.charCodeAt(i+1)*256)/4-4096;};
  const bins=new Map(),cell=42;
  for(const [,,line] of features)for(let i=1;i<line.length;i++){let a=line[i-1],b=line[i],steps=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/15));for(let j=0;j<=steps;j++){let x=a[0]+(b[0]-a[0])*j/steps,z=a[1]+(b[1]-a[1])*j/steps,key=Math.floor(x/cell)+','+Math.floor(z/cell);if(!bins.has(key))bins.set(key,[]);bins.get(key).push([x,z]);}}
  function near(x,z){let bx=Math.floor(x/cell),bz=Math.floor(z/cell);for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(const [u,v] of bins.get((bx+i)+','+(bz+j))||[])if(Math.hypot(x-u,z-v)<27)return true;return false;}
  const trees=[];let seed=81443;const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const area=(maxX-minX)*(maxZ-minZ),attempts=Math.min(23000,Math.max(1200,Math.round(area/640)));
  for(let i=0;i<attempts;i++){let x=minX+(maxX-minX)*random(),z=minZ+(maxZ-minZ)*random(),h=elevation(x,z),norm=(h-model.min)/(model.max-model.min||1);
    if(near(x,z)||h>3250||random()<.12+Math.max(0,norm-.65)*.85)continue;
    trees.push([Math.round(x),Math.round(z),Math.round(9+random()*14),Math.floor(random()*8)]);
  }
  const length=line=>line.reduce((sum,p,i)=>i?sum+Math.hypot(p[0]-line[i-1][0],p[1]-line[i-1][1]):sum,0);
  const longest=features.map(x=>x[2]).sort((a,b)=>length(b)-length(a))[0];
  let sample=[];
  if(longest){let line=[...longest];if(elevation(...line[0])<elevation(...line.at(-1)))line.reverse();const [lon,lat,es,ns]=model.geography;sample=[line.map(([x,z])=>({longitude:lon+x/es,latitude:lat-z/ns}))];}
  // Match the shared viewer's packed-elevation origin, not the prior Canvas exaggeration.
  const lifts=(paths?.lifts||[]).filter(x=>x[2]?.length>=4).map(([name,,flat],i)=>[name||'Unnamed lift '+(i+1),'lift',Array.from({length:flat.length/2},(_,j)=>[flat[2*j],-flat[2*j+1]])]);
  return {...model,features:features.concat(lifts),base:Number.isFinite(model.base)?model.base:4096+(model.min+model.max)/2,trees,buildings:[],sample,renderVersion:'slopebuddy-panorama-v12-studio1',trailSnowStyle:'merged-network-v1'};
}
const approvedMapLoads=new Map();
async function loadApprovedMap(service,match,revision){
  if(!service||!match||!revision||['sugar','beech','marshall-hill'].includes(match.key))return null;
  const manifest=await loadSharedMapManifest(revision);
  if(!manifest)throw Error("Approved map catalog unavailable");
  const entry=closestApprovedMap(manifest.maps,match.key||match.name,match.longitude,match.latitude);
  if(!entry||!/^([a-z0-9-]+)$/.test(entry.id)||!/^([0-9a-f]{64})$/.test(entry.revision))return null;
  const key='approved-map/v1/'+entry.id+'/'+entry.revision;
  if(approvedMapLoads.has(key))return approvedMapLoads.get(key);
  const valid=p=>p?.schema==='slopebuddy-map-v1'&&p.revision===entry.revision&&p.model?.size?.[0]===193&&p.model.size[1]===193&&
    p.model.heights?.length===99332&&p.model.geography?.length===4&&p.model.geography.every(Number.isFinite)&&
    p.model.extent?.length===4&&p.model.extent.every(Number.isFinite)&&Number.isFinite(p.model.min)&&Number.isFinite(p.model.max)&&
    Array.isArray(p.paths?.runs)&&p.paths.runs.length>0;
  const promise=(async()=>{
    let pkg;try{pkg=JSON.parse(localStorage.getItem(key))}catch{}
    if(!valid(pkg)){
      if(location.protocol==='slopebuddy:'&&window.slopeNative){
        // Prefer explicitly downloaded local data before any network request.
        const pinned=await nativeMapData('offlinePackage',{id:entry.id}).catch(()=>null);
        if(pinned&&/^[a-f0-9]{64}$/.test(pinned.revision||'')&&pinned.schema==='slopebuddy-map-v1'&&
           pinned.model?.size?.[0]===193&&pinned.model.size[1]===193&&pinned.model.heights?.length===99332&&
           pinned.model.geography?.length===4&&pinned.model.geography.every(Number.isFinite)&&
           pinned.model.extent?.length===4&&pinned.model.extent.every(Number.isFinite)&&
           Number.isFinite(pinned.model.min)&&Number.isFinite(pinned.model.max)&&pinned.paths?.runs?.length){
          return approvedViewerModel(pinned.model,pinned.paths);
        }
        pkg=await nativeMapData('package',{id:entry.id,revision:entry.revision});
      }else{
        const r=await fetch(service.replace(/\/$/,'')+'/v1/maps/'+entry.id+'/'+entry.revision,{signal:AbortSignal.timeout(15000),credentials:'omit'});
        if(!r.ok)throw Error('Approved map unavailable');
        pkg=await r.json();
      }
      if(!valid(pkg))throw Error('Invalid approved map package');
      try{
        const keys=Object.keys(localStorage).filter(k=>k.startsWith('approved-map/v1/'));
        while(keys.length>=16)localStorage.removeItem(keys.shift());
        localStorage.setItem(key,JSON.stringify(pkg));
      }catch{}
    }
    return approvedViewerModel(pkg.model,pkg.paths);
  })();
  approvedMapLoads.set(key,promise);promise.catch(()=>approvedMapLoads.delete(key));
  if(approvedMapLoads.size>16)approvedMapLoads.delete(approvedMapLoads.keys().next().value);
  return promise;
}
function useTerrainModel(service,match,libraryURL,libraryRevision){
  const id=terrainKey(match);
  const [ready,setReady]=React.useState(null);
  React.useEffect(()=>{
    if((!service&&!libraryURL)||!id)return;
    let cancelled=false,timer,attempts=0;
    const run=async()=>{
      let model=null,failed=false;
      try{model=await loadApprovedMap(libraryURL,match,libraryRevision)}catch{failed=true}
      if(cancelled)return;
      if(model){setReady({id,model});return}
      try{
        const fallback=await loadTerrain(service,id);
        if(!cancelled)setReady({id,model:fallback});
      }catch{failed=true}
      if(!cancelled&&failed&&++attempts<3)timer=setTimeout(run,attempts*5000);
    };
    run();
    return ()=>{cancelled=true;clearTimeout(timer)};
  },[service,id,libraryURL,libraryRevision]);
  return ready?.id===id?ready.model:null;
}

function SugarPanorama({initialGroupReplay=false,replayEnabled=false,replayExample=false,replayResort='',replayRuns=[],replayFocus=null,onReplayRun,terrain=null,terrainName='',resort='sugar',segments=[],fix=null,buddies=[],revision=0,sourceId='',allowSample=false,example=false,historyPlayback=false,focusedSegments=null,buddiesControl=false,showBuddies=false,assistanceBuddy,onBuddyVisibilityChange,ownName='',ownStatus,onOwn,onBuddy,onTrackCoverage}) {
  const mapName=(terrain?terrainName:resort==='beech'?'Beech Mountain':'Sugar Mountain')+' 3D map';
  const fileOrigin=location.protocol==='slopebuddy:';
  const targetOrigin=fileOrigin?'*':location.origin;
  const frame=React.useRef(null);
  const opener=React.useRef(null);
  const replayPosition=React.useRef(null);
  const replayScene=React.useRef({routes:null,frame:null});
  const [exportStatus,setExportStatus]=React.useState('');
  function sendScene(message){
    if(message.type==='clear')replayScene.current={routes:null,frame:null};
    else replayScene.current[message.type]=message;
    frame.current?.contentWindow?.postMessage({type:'slope-cinematic',scene:message},targetOrigin);
  }
  function exportVideo(){
    setExportStatus('Rendering a 15-second highlight… keep this screen open.');
    frame.current?.contentWindow?.postMessage({type:'slope-cinematic-export'},targetOrigin);
  }
  function replayZoom(factor){frame.current?.contentWindow?.postMessage({type:'slope-replay-zoom',factor},targetOrigin)}
  function sendReplay(position){replayPosition.current=position;frame.current?.contentWindow?.postMessage({type:'slope-replay-position',position},targetOrigin)}
  const sent=React.useRef({sourceId:null,counts:[]});
  const [expanded,setExpanded]=React.useState(false);
  // A saved session opens in the traditional map overview. Replay is explicitly entered.
  const [replaySource,setReplaySource]=React.useState(null);
  const replayOpen=replayEnabled&&replaySource===sourceId;
  const replayEntry=React.useRef(null),priorFocus=React.useRef(null);
  function openReplay(){priorFocus.current=replayFocus;setExportStatus('');setReplaySource(sourceId);}
  function closeReplay(){
    setReplaySource(null);setExportStatus('');sendScene({type:'clear'});sendReplay(null);
    onReplayRun?.(priorFocus.current);
    requestAnimationFrame(()=>replayEntry.current?.focus());
  }
  React.useEffect(()=>{setReplaySource(initialGroupReplay&&replayEnabled?sourceId:null);setExportStatus('');sendScene({type:'clear'});sendReplay(null);},[sourceId,replayEnabled,initialGroupReplay]);
  function sendMap(reset=false) {
    if(!frame.current?.contentWindow)return;
    const ends=sent.current.ends||[];
    const replaced=ends.some((end,index)=>{
      const point=segments[index]?.[end.count-1];
      return end.count>0&&(!point||point.longitude!==end.longitude||point.latitude!==end.latitude);
    });
    const fresh=reset||replaced||sent.current.sourceId!==sourceId;
    const counts=fresh?[]:sent.current.counts;
    const additions=segments.flatMap((segment,index)=>{
      const offset=counts[index]||0;
      return offset<segment.length?[{index,points:segment.slice(offset).map(point=>[point.longitude,point.latitude])}]:[];
    });
    frame.current.contentWindow.postMessage({type:'slope-session-map',reset:fresh,additions,
      location:fix?[fix.longitude,fix.latitude]:null,interactive:expanded,example,focusedSegments,
      showBuddies:buddiesControl&&showBuddies,
      ownName,ownStatus,buddies:buddies.filter(person=>liveBuddyFix(person.location)).map(person=>({
        id:person.id,name:person.name,safety:person.safety,actionable:!!person.incident&&!person.foundBy,
        longitude:person.location?.longitude,latitude:person.location?.latitude}))},targetOrigin);
    sent.current={sourceId,counts:segments.map(segment=>segment.length),
      ends:segments.map(segment=>({...segment.at(-1),count:segment.length}))};
  }
  React.useEffect(()=>sendMap(),[sourceId,segments,fix,buddies,revision,expanded,example,focusedSegments,ownName,ownStatus,buddiesControl,showBuddies]);
  function collapse() {
    setExpanded(false);
    requestAnimationFrame(()=>opener.current?.focus());
  }
  React.useEffect(()=>{
    const onKey=event=>{if(expanded&&event.key==='Escape')collapse()};
    const onMessage=event=>{
      if(event.source!==frame.current?.contentWindow||
        (fileOrigin?!['null','slopebuddy://app'].includes(event.origin):event.origin!==location.origin))return;
      if(event.data?.type==='slope-cinematic-ready'){sendMap(true);for(const message of Object.values(replayScene.current))if(message)sendScene(message);return;}
      if(event.data?.type==='slope-cinematic-export-result'){
        const {data,mime,error}=event.data;
        if(error){setExportStatus(error);return}
        if(typeof data!=='string'||data.length>24000000||!['video/mp4','video/webm'].includes(mime)){setExportStatus('Video could not be exported.');return}
        if(fileOrigin&&window.slopeNative)window.slopeNative('shareReplayVideo','',{data,mime});
        else{const a=document.createElement('a');a.href='data:'+mime+';base64,'+data;a.download='SlopeBuddy-highlight.'+(mime==='video/mp4'?'mp4':'webm');a.click();}
        setExportStatus('Highlight ready to share.');return;
      }
      if(event.data?.type==='slope-map-failed')onTrackCoverage?.(false,'failed');
      if(event.data?.type==='slope-map-track-coverage')onTrackCoverage?.(event.data.drawable,'track');
      if(event.data?.type==='slope-map-close')collapse();
      if(event.data?.type==='slope-map-own')onOwn?.();
      if(event.data?.type==='slope-map-buddies'&&buddiesControl&&typeof event.data.enabled==='boolean')
        onBuddyVisibilityChange?.(event.data.enabled);
      if(event.data?.type==='slope-map-buddy'){
        const person=buddies.find(member=>member.id===event.data.id);
        if(person?.incident&&!person.foundBy)onBuddy?.(person);
      }
    };
    window.addEventListener('keydown',onKey);
    window.addEventListener('message',onMessage);
    return()=>{
      window.removeEventListener('keydown',onKey);
      window.removeEventListener('message',onMessage);
    };
  },[expanded,buddies,onOwn,onBuddy,onTrackCoverage,buddiesControl,onBuddyVisibilityChange]);
  return h(React.Fragment,null,h('section',{className:'session-panorama'+(expanded?' panorama-expanded':'')+(replayOpen?' replay-active':''),
    'aria-label':mapName},
    h('iframe',{ref:frame,src:'map-study/index.html?session=1&rev=24&resort='+resort+(allowSample?'&sample=1':'')+(historyPlayback?'&history=1':'')+(buddiesControl?'&buddies=1':''),title:mapName,
      onLoad:()=>{
        if(terrain)frame.current.contentWindow.postMessage({type:'terrain-data',model:terrain,name:terrainName},targetOrigin);
        sendMap(true);sendReplay(replayPosition.current);for(const message of Object.values(replayScene.current))if(message)sendScene(message);
      }}),
    buddiesControl&&assistanceBuddy&&h(MapAssistanceButton,{buddy:assistanceBuddy}),
    h('button',{type:'button',ref:opener,className:'panorama-expand',
      'aria-label':expanded?'Close full-screen map':'Expand map','aria-expanded':expanded,
      onClick:expanded?collapse:()=>setExpanded(true)},icon(expanded?'close':'expand')),
    replayOpen&&expanded&&h('div',{className:'replay-tier-label'},h(PlusExperience.Badge)),
    replayOpen&&h('div',{className:'replay-zoom-controls',role:'group','aria-label':'Replay zoom'},
      h('button',{type:'button','aria-label':'Zoom in',onClick:()=>replayZoom(1.25)},'+'),
      h('button',{type:'button','aria-label':'Zoom out',onClick:()=>replayZoom(1/1.25)},'−')),
    terrain?h('small',{className:'panorama-credit'},h('a',{href:'https://registry.opendata.aws/terrain-tiles/'},'Elevation · Mapzen Terrain Tiles'),' · ',h('a',{href:'https://www.openstreetmap.org/copyright'},'© OpenStreetMap contributors')):h('small',{className:'panorama-credit'},
      h('a',{href:'https://www.openstreetmap.org/copyright'},'© OpenStreetMap contributors'),' · ',
      h('a',{href:'https://www.usgs.gov/3d-elevation-program'},'USGS 3DEP'))),
    replayEnabled&&!replayOpen&&!expanded&&h('button',{ref:replayEntry,className:'hot full replay-launch','data-feature-tier':'plus',onClick:openReplay},icon('play'),'Watch replay',h(PlusExperience.Badge)),
    replayOpen&&h(PlusExperience.Replay,{key:sourceId,initialMode:initialGroupReplay?'buddies':'cinematic',onClose:closeReplay,segments:focusedSegments?focusedSegments.map(i=>segments[i]).filter(Boolean):segments,onPosition:sendReplay,onScene:sendScene,onExport:exportVideo,exportStatus,example:replayExample,expanded,resort:replayResort,name:ownName,runGroups:replayRuns,focus:replayFocus,onRunSelect:onReplayRun}));
}

function panoramaSegments(day) {
  if(!day)return [];
  return day.mode==='live'&&day.track?.length?day.track:(day.runs||[]).flatMap(run=>run.segments||(run.points?[run.points]:[]));
}

function toSkiDate(time) {
  return new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'numeric',day:'numeric'}).format(time instanceof Date?time:new Date(time));
}

function canContinueAtResort(day,resort) {
  if(!day||!resort||!day.endedAt||toSkiDate(day.endedAt)!==toSkiDate(Date.now()))return false;
  const todayResort=resort.key||resort.name;
  const recordedResort=day.match?.key||day.resort||day.match?.name;
  return sameSessionResort(todayResort,recordedResort);
}

function SameDaySessionChoice({day,onClose,onChoose}) {
  const dialog=React.useRef(null);
  const clock=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/New_York'});
  const end=clock.format(new Date(day.endedAt));
  const range=day.startedAt?'Today from '+clock.format(new Date(day.startedAt))+' to '+end:'Today at '+end;
  React.useLayoutEffect(()=>{dialog.current.showModal()},[]);
  return h('dialog',{className:'buddy-picker toast-dialog resume-dialog',ref:dialog,onClose,'aria-labelledby':'continue-session-title'},
    h(CloseButton,{label:'Cancel',className:'buddy-picker-close',onClick:()=>dialog.current.close()}),
    h('div',{className:'toast-dialog-heading'},h(SnowballMascot),h('h2',{id:'continue-session-title'},'Continue today’s session?')),
    h('p',{className:'resume-date-panel'},range),
    h('div',{className:'buddy-picker-actions'},
      h('button',{className:'hot',onClick:()=>onChoose(day.id)},'Continue last session'),
      h('button',{onClick:()=>onChoose(null)},'Start new session')));
}

function DeleteSessionPrompt({day,onClose,onDelete}) {
  return h(BuddyMessageDialog,{title:'Delete session?',onClose},
    h('p',null,historyDate(day)),
    h('p',null,'This permanently deletes the session, its runs, and its GPS track from this iPhone.'),
    h('div',{className:'buddy-picker-actions'},
      h('button',{type:'button',onClick:onClose},'Cancel'),
      h('button',{type:'button',className:'delete-confirm',onClick:onDelete},'Delete session')));
}

function MarshallMovementMap({track=[],focused=null,label='Marshall Hills GPS route',flat=false}) {
  const segments=track.filter(segment=>segment.length>1);
  const points=track.flat();
  if(!points.length)return h('p',{className:'empty'},'Waiting for GPS movement.');
  const origin=points[0];
  const eastScale=111195*Math.cos(origin.latitude*Math.PI/180);
  const project=point=>[
    (point.longitude-origin.longitude)*eastScale,
    (origin.latitude-point.latitude)*111195*.75-(flat?0:((point.elevation||0)-(origin.elevation||0))*.4),
  ];
  const screen=points.map(project);
  const xs=screen.map(point=>point[0]),ys=screen.map(point=>point[1]);
  const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
  const scale=Math.min(300/Math.max(right-left,12),185/Math.max(bottom-top,12));
  const display=point=>{
    const [x,y]=project(point);
    return [180+(x-(left+right)/2)*scale,125+(y-(top+bottom)/2)*scale];
  };
  const current=display(points.at(-1));
  const route=h('svg',{className:'marshall-movement-map',viewBox:'0 0 360 250',role:'img','aria-label':label},
    ...segments.map((segment,index)=>h('polyline',{key:index,points:segment.map(point=>display(point).join(',')).join(' '),
      fill:'none',stroke:'#ef6713',strokeWidth:4,strokeLinecap:'round',strokeLinejoin:'round',
      opacity:focused===null||(Array.isArray(focused)?focused.includes(index):index===focused)?1:.16})),
    h('circle',{cx:current[0],cy:current[1],r:5,fill:'#0873c0',stroke:'#fff',strokeWidth:2}));
  return h(MapViewer,{label,rotatable:false,aspect:360/250},route);
}

function projectMarshallMap(alignment) {
  const origin=alignment?.entrance, house=alignment?.house;
  if(!origin||!house)return null;
  const eastScale=111195*Math.cos(origin.latitude*Math.PI/180);
  const offset=point=>[(point.longitude-origin.longitude)*eastScale,(origin.latitude-point.latitude)*111195];
  const [east,south]=offset(house);
  const lengthSquared=east*east+south*south;
  const minimum=Math.max(8,origin.accuracy+house.accuracy);
  if(!Number.isFinite(lengthSquared)||!Number.isFinite(minimum)||lengthSquared<minimum*minimum)return null;
  // The fixed coordinates mark the two ends of the drawn driveway in the 640×400 illustration.
  const dx=476-214,dy=246-257;
  const a=(east*dx+south*dy)/lengthSquared,b=(east*dy-south*dx)/lengthSquared;
  return point=>{
    const [x,y]=offset(point);
    return [214+a*x-b*y,257+b*x+a*y];
  };
}

function MarshallResortMap({track=[],focused,native,active,showBuddies,onBuddyVisibilityChange,onOwn,onBuddy}) {
  const [showTrack,setShowTrack]=React.useState(false);
  const project=projectMarshallMap(native?.marshall?.alignment);
  const last=track.at(-1)?.at(-1);
  const live=native?.location;
  const fresh=liveBuddyFix(live)&&live.accuracy<=45;
  const location=active&&fresh?live:last;
  const pin=project&&location?project(location):null;
  const trails=track.filter(segment=>segment.length>1);
  const visible=active&&showBuddies;
  const center=native?.marshall?.pin||native?.session?.match;
  // Without driveway calibration, anchor relative GPS at the house end of the drawing.
  const gpsPoint=fix=>{
    const x=(fix.longitude-center.longitude)*111195*Math.cos(center.latitude*Math.PI/180);
    const y=(fix.latitude-center.latitude)*111195;
    const scale=140/Math.max(25,center.radius);
    return [476+x*scale,246-y*scale];
  };
  const markers=visible&&(project||center)?
    liveMapPeople(native).flatMap(person=>{
      const [x,y]=(project||gpsPoint)(person.location);
      if(x<0||x>640||y<0||y>400)return [];
      return [h(MapBuddyPin,{key:person.id,person,x:x/6.4,y:y/4,
        onClick:person.own?onOwn:person.incident&&!person.foundBy?()=>onBuddy(person):undefined})];
    }):[];
  return h(React.Fragment,null,
    h(MapViewer,{label:'Marshall Hills trail map',rotatable:false,aspect:640/400,
      controls:active&&h(MapBuddyToggle,{buddy:native?.buddy,enabled:showBuddies,onClick:()=>onBuddyVisibilityChange(!showBuddies)})},
      h('div',{className:'marshall-resort-map'},
        h('img',{src:'marshall-hills-map.webp',width:640,height:400,
          alt:'Marshall Hills trail map showing the house and driveway.'}),
        project&&h('svg',{viewBox:'0 0 640 400','aria-hidden':true},
          ...trails.map((segment,index)=>h('polyline',{key:index,points:segment.map(point=>project(point).join(',')).join(' '),
            fill:'none',stroke:'#0068b5',strokeWidth:6,strokeLinecap:'round',strokeLinejoin:'round',
            opacity:focused==null||focused===index?1:.24})),
          !visible&&pin&&h('circle',{cx:pin[0],cy:pin[1],r:8,fill:'#0068b5',stroke:'#fff',strokeWidth:3})),
        ...markers)),
    !visible&&!project&&trails.length>0&&h('button',{type:'button',className:'full marshall-route-toggle',
      'aria-expanded':showTrack,onClick:()=>setShowTrack(!showTrack)},showTrack?'Hide recorded GPS track':'View recorded GPS track'),
    !visible&&!project&&showTrack&&h(MarshallMovementMap,{track,focused}));
}

// A display preference only: never starts or stops GPS or live buddy sharing.
const buddyMapVisibilityKey='slope.map.showBuddies';
function useBuddyMapVisibility() {
  const [showBuddies,setShowBuddies]=React.useState(()=>load(buddyMapVisibilityKey,false)===true);
  const change=React.useCallback(enabled=>{
    try{localStorage.setItem(buddyMapVisibilityKey,JSON.stringify(enabled===true))}catch{}
    setShowBuddies(enabled===true);
  },[]);
  return [showBuddies,change];
}

function resortMapIdentity(match){return match?.key||match?.name||''}
function useResortMapChoices(match,libraryRevision) {
  const identity=resortMapIdentity(match);
  const [catalog,setCatalog]=React.useState(null);
  const [selection,setSelection]=React.useState(null);
  React.useEffect(()=>{
    if(!match)return;
    let cancelled=false;
    loadResortIndex().then(data=>{if(!cancelled)setCatalog(data.areas)}).catch(()=>{});
    return ()=>{cancelled=true};
  },[identity,libraryRevision]);
  const choices=overlappingMapChoices(match,catalog||[]);
  const preferenceKey='slope.map.resort.'+identity;
  const preferred=selection?.identity===identity?selection.map:load(preferenceKey,null);
  const displayed=choices.find(choice=>resortMapIdentity(choice)===preferred)||match;
  function choose(choice){
    const map=resortMapIdentity(choice);
    setSelection({identity,map});
    try{localStorage.setItem(preferenceKey,JSON.stringify(map))}catch{}
  }
  return {choices,displayed,choose};
}

function SessionRuns({day,native,active=false,buddyOnly=false,groupReplay=false}) {
  const [showBuddies,onBuddyVisibilityChange]=useBuddyMapVisibility();
  const [selected,setSelected]=React.useState(null);
  const [mapCoverage,setMapCoverage]=React.useState(null);
  const [showStatus,setShowStatus]=React.useState(false);
  const [found,setFound]=React.useState(null);
  const resort=skiResorts[day.resort];
  const mapChoice=useResortMapChoices(day.match,native?.mapLibraryRevision);
  const mapMatch=mapChoice.displayed;
  const displayedMap=resortMapIdentity(mapMatch)||day.resort;
  const otherMap=!!mapMatch&&resortMapIdentity(mapMatch)!==resortMapIdentity(day.match);
  const covered=mapCoverage?.map===displayedMap?mapCoverage.drawable:null;
  const terrain=useTerrainModel(native?.terrainService,mapMatch,native?.mapLibraryURL,native?.mapLibraryRevision);
  React.useEffect(()=>setMapCoverage(null),[displayedMap,native?.mapLibraryRevision,terrain]);
  const hasPanorama=!!terrain||['sugar','beech'].includes(displayedMap);
  if(!day.id&&resort&&!hasPanorama)return h(ResortRuns,{resort,day,historyPlayback:!active});
  const trackFor=run=>run.segments||(run.points?[run.points]:[]);
  const entries=day.example?
    resort.runs.map(run=>({...run,segments:(day.resort==='sugar'?sugarExampleTracks:beechExampleTracks)[run.name]||[]})):
    day.runs?.length?day.runs.map((run,index)=>({...run,name:run.name||'Run '+(index+1),segments:trackFor(run)})):
    (day.track||[]).filter(segment=>segment.length>1).map((segment,index)=>({name:'GPS segment '+(index+1),segments:[segment]}));
  const segments=[];
  const groups=entries.map(run=>run.segments.map(segment=>segments.push(segment)-1));
  const focused=selected===null?null:groups[selected];
  const realTrack=segments.some(segment=>segment.length>1);
  const fallback=realTrack&&(!hasPanorama||covered===false);
  const mph=value=>Number.isFinite(value)?value.toFixed(1)+' mph':'—';
  const headers=['Runs','Distance','Top Speed','Average Speed','Vertical','Time'];
  return h('section',{className:'sugar-demo'},
    title(resort?.name||(day.movementMode?'Marshall Hills':day.match?.name)||'Ski Session',buddyOnly?'Buddy session':active?'In progress':historyDate(day)),
    !buddyOnly&&h(RunMetrics,metricsForSession(day)),
    !buddyOnly&&!day.example&&!day.movementMode&&native?.plusPreview&&h(PlusExperience.SessionMetrics,{day}),
    mapChoice.choices.length>1&&h('div',{className:'map-toggle resort-map-toggle',role:'group','aria-label':'Resort map'},
      ...mapChoice.choices.map(choice=>h('button',{type:'button',key:resortMapIdentity(choice),
        'aria-pressed':displayedMap===resortMapIdentity(choice),onClick:()=>{
          if(displayedMap===resortMapIdentity(choice))return;
          setMapCoverage(null);mapChoice.choose(choice);
        }},resortMapLabel(choice.name)))),
    terrain&&!terrain.features?.length&&h('p',{className:'resort-location-status',role:'status'},'Trail map unavailable · terrain only'),
    day.movementMode&&native?.marshall?.enabled!==false?h(MarshallResortMap,{track:day.track,focused:selected,native,active,showBuddies,onBuddyVisibilityChange,
      onOwn:()=>setShowStatus(true),onBuddy:setFound}):
    hasPanorama&&covered!==false?h(SugarPanorama,{initialGroupReplay:groupReplay,replayEnabled:!active&&!buddyOnly&&realTrack,replayExample:!!day.example,replayResort:day.match?.key||day.resort,replayRuns:entries,replayFocus:selected,onReplayRun:setSelected,key:displayedMap+':'+(terrain?'generated:'+ (terrain.features?.length?'approved':'fallback')+':'+(native?.mapLibraryRevision||'fallback'):'bundled'),terrain,terrainName:mapMatch?.name,resort:terrain?'generated':displayedMap,segments,focusedSegments:focused,sourceId:day.id||day.resort,
      buddiesControl:active,showBuddies,assistanceBuddy:native?.buddy,onBuddyVisibilityChange,onOwn:()=>setShowStatus(true),onBuddy:setFound,
      onTrackCoverage:(drawable,reason)=>{if(!otherMap||reason==='failed')setMapCoverage({map:displayedMap,drawable})},
      ownName:native?.profile?.name||native?.buddy?.roster?.name||'You',
      ownStatus:native?.buddy?.roster?.safety,
      fix:active&&native&&liveMapPeople(native).some(person=>person.own)?native.location:null,revision:native?.mapRevision,
      buddies:active&&native?sessionBuddySkiers(native,day.match):[]}):
    native&&mapMatch&&(active||mapChoice.choices.length>1)?h(LiveTerrainRuns,{key:displayedMap,native,day,match:mapMatch,active,fitResortOnly:otherMap,runs:entries,focusRun:selected,showBuddies,onBuddyVisibilityChange,onOwn:()=>setShowStatus(true),onBuddy:setFound}):
    fallback?h(MarshallMovementMap,{track:segments,focused,flat:true,label:'Recorded GPS route'}):null,
    active&&showStatus&&h(ActiveRunBuddies,{native,onClose:()=>setShowStatus(false)}),
    active&&found&&h(BuddyFoundPrompt,{member:found,buddy:native.buddy,onClose:()=>setFound(null)}),
    !buddyOnly&&(entries.length?h('div',{className:'run-list sugar-run-list',role:'table','aria-label':'Run statistics'},
      h('div',{className:'session-run-details run-grid-header',role:'row'},
        ...headers.map(label=>h('span',{key:label,role:'columnheader'},label))),
      ...entries.map((run,index)=>h('div',{className:'run sugar-run session-run-details',role:'row',key:index,
        'data-selected':selected===index,onClick:()=>setSelected(selected===index?null:index)},
        h('span',{role:'cell'},h('button',{type:'button','aria-pressed':selected===index},run.name)),
        h('span',{role:'cell'},run.distance??(Number.isFinite(run.mi)?run.mi.toFixed(2)+' mi':'—')),
        h('span',{role:'cell'},run.speed??mph(run.top)),
        h('span',{role:'cell'},run.sec>0&&Number.isFinite(run.mi)?mph(run.mi*3600/run.sec):'—'),
        h('span',{role:'cell'},Number.isFinite(run.ft)?Math.round(run.ft).toLocaleString()+' ft':'—'),
        h('span',{role:'cell'},Number.isFinite(run.sec)?time(Math.floor(run.sec)):'—')))):
      !day.movementMode&&h('p',{className:'empty'},active?'No completed runs yet.':'No GPS movement recorded.')));

}

function elapsedDisplay(seconds,sampleAt,paused,now=Date.now()) {
  return Math.max(0,Math.floor(seconds+(paused||!Number.isFinite(sampleAt)?0:Math.max(0,now-sampleAt)/1000)));
}
function LiveElapsed({seconds,sampleAt,paused}) {
  const [,refresh]=React.useReducer(value=>value+1,0);
  React.useEffect(()=>{
    if(paused||!Number.isFinite(sampleAt))return;
    const update=()=>refresh();
    const timer=setInterval(update,250);
    document.addEventListener('visibilitychange',update);
    return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',update)};
  },[paused,sampleAt]);
  return time(elapsedDisplay(seconds,sampleAt,paused));
}

function LiveSpeedGauge({speed,sampleAt,paused}) {
  const [,refresh]=React.useReducer(value=>value+1,0);
  React.useEffect(()=>{
    if(paused||!Number.isFinite(sampleAt))return;
    const remaining=15000-(Date.now()-sampleAt);
    if(remaining<=0)return;
    const timer=setTimeout(refresh,remaining+5);
    return()=>clearTimeout(timer);
  },[sampleAt,paused]);
  const stale=Number.isFinite(sampleAt)&&Date.now()-sampleAt>15000;
  return speedGauge(paused||stale?0:speed);
}

function SkiApp({profileId,changeProfile}){
  const nativeUI=!!window.slopeNative;
  const [native,setNative]=React.useState(null);
  useTerrainModel(native?.terrainService,native?.session?.match||native?.startResort,native?.mapLibraryURL,native?.mapLibraryRevision);
  const stateKey=profileId==='john'?'slope-state-v1':'slope-state-v1:'+profileId;
  const [s,setState]=React.useState(()=>{const saved=load(stateKey,{}); const {owner,connected,device,comp,...remaining}=saved; return {...init,...remaining,open:true,tab:'Session',selected:null};});
  const [parties,setParties]=React.useState(readBuddyParties);
  const [pickBuddies,setPickBuddies]=React.useState(false);
  const [continueDay,setContinueDay]=React.useState(null);
  const [deleteDay,setDeleteDay]=React.useState(null);
  const [runsHistory,setRunsHistory]=React.useState(false);
  const [plusView,setPlusView]=React.useState(null);
  const [groupReplayId,setGroupReplayId]=React.useState(null);
  React.useEffect(()=>{if(s.tab!=='Runs')setPlusView(null)},[s.tab]);
  const logoTaps=React.useRef({count:0,last:0});
  function tapLogo() {
    if(!nativeUI||native?.webPreview||native?.marshall?.enabled===false||s.active)return;
    const now=Date.now();
    const count=now-logoTaps.current.last<700?logoTaps.current.count+1:1;
    logoTaps.current={count:count===5?0:count,last:now};
    if(count===5)nativeCommand('configureLocalResort');
  }
  const resumeId=React.useRef(null);
  const [buddyMessage,setBuddyMessage]=React.useState('');
  const activityKey='slope-buddy-seen:'+profileId;
  const [seenActivity,setSeenActivity]=React.useState(()=>load(activityKey,'[]'));
  const activity=buddyActivity(parties,profileId);
  const hasBuddyUpdate=s.tab!=='Buddies'&&(nativeUI?native?.buddy?.activity:seenActivity!==activity);
  React.useEffect(()=>{
    if(nativeUI){window.slopeNative('read',s.tab==='Buddies'?'yes':'no');return}
    if(s.tab!=='Buddies')return;
    setSeenActivity(activity);
    try{localStorage.setItem(activityKey,JSON.stringify(activity))}catch{}
  },[s.tab,activity,activityKey,nativeUI]);
  const current=React.useRef(s);
  const refreshParties=React.useCallback(()=>setParties(readBuddyParties()),[]);
  const dispatch=React.useCallback(action=>{
    const previous=current.current;
    if(nativeUI){
      if(action.type==='end'||action.type==='start'||(action.type==='set'&&action.key==='paused')){
        window.slopeNative(action.type==='set'?'pause':action.type,action.type==='set'?(action.value?'yes':'no'):undefined,action.type==='start'?{resumeId:action.resumeId,invitees:action.invitees,room:action.room}:undefined);
        // Open the saved detail only after the recorder confirms which session ended.
        const tab=action.type==='end'?null:action.tab;
        if(tab){
          current.current={...current.current,tab,selected:null};
          setState(current.current);
        }
        return;
      }
      if(action.type==='tick')return;
    }
    const next=reducer(previous,action);
    if(next===previous)return;
    current.current=next;
    // Save before iOS can suspend the page after the action.
    try{localStorage.setItem(stateKey,JSON.stringify(next))}catch{}
    if(action.type==='end'&&previous.d.buddyPartyId){
      try{endBuddyParty(previous.d.buddyPartyId)}catch{setBuddyMessage('The buddy session could not be closed.')}
      refreshParties();
    }
    setState(next);
  },[stateKey,refreshParties,nativeUI]);
  const openLocatedResort=React.useCallback(()=>{

  },[dispatch]);
  const browserLookup=useResortLocation(openLocatedResort,nativeUI);
  React.useEffect(()=>{
    if(!nativeUI)return;
    window.slopeOpenBuddies=()=>{dispatch({type:'set',key:'tab',value:'Buddies'});window.scrollTo(0,0)};
    window.slopeReceive=value=>{
      setMapLibraryRevision(value.mapLibraryRevision||"");
      setConnectedResortPairs(value.connectedResortPairs||[]);
      const previous=current.current;
      const data=value.session||value.history[0]||fresh();
      const finished=previous.active&&!value.session?value.history.find(day=>sessionKey(day)===sessionKey(previous.d)):null;
      const removed=previous.tab==='RunsDay'&&previous.history.some(day=>sessionKey(day)===previous.selected)&&
        !value.history.some(day=>sessionKey(day)===previous.selected);
      const invitation=value.buddy?.openInvitation;
      if(invitation)window.slopeNative('handleInvitation');
      const home=value.openSession&&!invitation&&!value.buddy?.pendingCode;
      const tab=invitation?'Buddies':home?'Session':finished?'RunsDay':removed?'Runs':previous.tab;
      if(home){setPickBuddies(false);setContinueDay(null);setDeleteDay(null);window.scrollTo(0,0)}
      current.current={...previous,active:!!value.session,paused:value.paused,
        d:data,p:data,tab,history:value.history,selected:home||removed?null:finished?sessionKey(finished):previous.selected};
      if(invitation||finished)window.scrollTo(0,0);
      setNative(value);
      setState(current.current);
    };
    window.slopeNative('ready');
    return()=>{delete window.slopeReceive;delete window.slopeOpenBuddies};
  },[nativeUI,dispatch]);
  React.useEffect(()=>{
    if(!nativeUI||native?.webPreview||s.active||s.tab!=='Session')return;
    const refresh=()=>{if(!document.hidden)nativeCommand('refreshResort')};
    const timer=setInterval(refresh,30000);
    return()=>clearInterval(timer);
  },[nativeUI,native?.webPreview,s.active,s.tab]);
  const lookup=nativeUI?nativeResortLookup(native):browserLookup;
  const ownParty=parties.find(party=>s.active&&party.id===s.d.buddyPartyId);
  const detectedResort=lookup.result.match;
  React.useEffect(()=>{
    if(nativeUI||!ownParty||ownParty.resort||!detectedResort)return;
    try{
      if(updateBuddyParty(ownParty.id,profileId,{resort:detectedResort}))refreshParties();
    }catch{}
  },[ownParty,detectedResort,profileId,refreshParties,nativeUI]);
  React.useEffect(()=>{
    const sync=event=>{
      if(event.key===null||event.key.startsWith(buddyPartyPrefix)||event.key.startsWith(buddyReplyPrefix))refreshParties();
      if(event.key===null||event.key===activityKey)setSeenActivity(load(activityKey,'[]'));
    };
    window.addEventListener('storage',sync);
    return()=>window.removeEventListener('storage',sync);
  },[refreshParties,activityKey]);

  React.useEffect(()=>{
    if(continueDay&&!canContinueAtResort(continueDay,native?.startResort))setContinueDay(null);
  },[continueDay,native?.startResort?.key,native?.startResort?.name]);

  function chooseSession() {
    resumeId.current=null;
    if(nativeUI&&!native?.startResort){nativeCommand('checkStartResort');return}
    if(window.SlopeInternal?.active(native)){startWithBuddies([],null);return}
    if(canContinueAtResort(native?.continuableSession,native?.startResort))setContinueDay(native.continuableSession);
    else openStartPicker();
  }

  function openStartPicker() {
    const hasFriends=native?.buddy?.roster?.members?.some(p=>p.status==='accepted');
    const hasInvites=native?.buddy?.roster?.liveSessions?.some(room=>!room.joined);
    if(nativeUI&&!hasFriends&&!hasInvites){startWithBuddies([],null);return}
    setPickBuddies(true);
  }

  function startWithBuddies(invitees,room) {
    if(nativeUI){
      dispatch({type:'start',resumeId:resumeId.current,invitees,room,tab:'Session'});
      setPickBuddies(false);
      return true;
    }
    if(current.current.active){setPickBuddies(false);return true}
    let buddyPartyId;
    try{
      if(invitees.length)buddyPartyId=createBuddyParty(profileId,invitees,lookup.result.match);
    }catch{return false}
    dispatch({type:'start',tab:'Runs',buddyPartyId});
    refreshParties();
    setPickBuddies(false);
    return true;
  }

  function respond(party,status) {
    try{
      const changed=replyToBuddyInvite(party,profileId,status);
      setBuddyMessage(changed?'':'That invitation is no longer awaiting a response.');
      if(changed&&status==='accepted')dispatch({type:'set',key:'tab',value:'Runs'});
    }catch{setBuddyMessage('Your response could not be saved. Try again.')}
    refreshParties();
  }
  function editBuddies(change) {
    const session=current.current;
    if(!session.active)return false;
    try{
      if(session.d.buddyPartyId){
        if(!updateBuddyParty(session.d.buddyPartyId,profileId,change)){
          setBuddyMessage('This buddy session is no longer available.');
          refreshParties();
          return false;
        }
      }else{
        const id=createBuddyParty(profileId,change.invite,lookup.result.match);
        dispatch({type:'buddyParty',id});
      }
      setBuddyMessage('');
      refreshParties();
      return true;
    }catch{
      setBuddyMessage('Buddy changes could not be saved. Try again.');
      return false;
    }
  }
  React.useEffect(()=>{
    if(nativeUI)return;
    const timer=setInterval(()=>dispatch({type:'tick'}),1000);
    const restoreSession=event=>{
      if(event.persisted&&current.current.active)dispatch({type:'set',key:'tab',value:'Session'});
    };
    window.addEventListener('pageshow',restoreSession);
    return()=>{
      clearInterval(timer);
      window.removeEventListener('pageshow',restoreSession);
    };
  },[dispatch,nativeUI]);
  const send=type=>dispatch({type}),set=(key,value)=>dispatch({type:'set',key,value}),b=(label,fn,cls='',disabled=false)=>h('button',{onClick:fn,className:cls,disabled},label),opts=(values,key)=>h('select',{value:s[key],onChange:e=>set(key,key==='rate'?+e.target.value:e.target.value)},...values.map(v=>h('option',{value:v,key:v},key==='rate'?v+'×':v))),stats=(x,live=false)=>h('div',{className:'stats'},
  tile('Top speed',x.top.toFixed(1)+' mph','speed'),
  x.mode!=='live'&&!x.movementMode&&tile('Avg downhill',avg(x).toFixed(1)+' mph','bars'),
  tile('Distance',x.mi.toFixed(2)+' mi','route'),
  tile('Vertical',Math.round(x.ft).toLocaleString()+' ft','session'),
  x.mode!=='live'&&!x.movementMode&&tile('Runs',x.runs.length,'route'),
  tile('Elapsed',live?h(LiveElapsed,{key:x.id,seconds:x.elapsedExact??x.sec,sampleAt:x.elapsedSampleAt,paused:s.paused}):time(x.sec),'clock'));
const welcome=s.open&&!s.active&&s.tab==='Session';
const savedDays=s.history.filter(day=>!native?.session?.id||day.id!==native.session.id);
const historyDays=[...savedDays,...sampleSkiDays.filter(day=>['sugar','beech'].includes(day.resort)).map(day=>({...day,example:true}))];
const invitations=parties.filter(party=>party.members.some(member=>member.id===profileId&&member.status==='pending'));
const joinedParty=parties.find(party=>party.members.some(member=>member.id===profileId&&member.status==='accepted'));
const buddyGroup=ownParty?.members.length?ownParty:joinedParty||ownParty;
let d=s.p,w=s.d,v;
if(s.tab==='Simulator')v=h('div',null,h('h2',null,'Developer Tools'),h('div',{className:'panel'},h('div',{className:'line'},h('b',null,'Prototype version'),h('small',null,'v'+PROTOTYPE_VERSION)),b('↻ Refresh App',()=>refreshPrototype(false),'full'),h('p',null,h('small',null,'Reload the latest available prototype.')),b('Force Update',()=>refreshPrototype(true),'full'),h('p',null,h('small',null,'Clear Slope Buddy’s downloaded app files and reload. Ski history and preferences are retained.'))),h('div',{className:'panel'},h('h3',null,'Ski-day simulator'),h('div',{className:'controls'},...['Skiing','Chairlift','Waiting','Lunch','GPS error'].map(x=>b(x,()=>set('phase',x),s.phase===x?'active':''))),h('div',{className:'line'},'Simulation speed',opts([1,10,30,60],'rate')),b(s.auto?'Stop auto day':'Auto ski day',()=>{if(!s.active)send('start');set('auto',!s.auto)},'hot full'),h('p',null,'Elevation: '+Math.round(w.alt)+' ft · Rejected GPS: '+w.bad),h('div',{className:'controls'},b(s.open?'Force-close phone':'Reopen phone',()=>send('close'))),...s.log.map((x,i)=>h('p',{key:i},h('small',null,x)))));else if(!s.open)v=h('div',{className:'welcome'},h('h2',null,'iPhone app closed'),h('p',null,'Phone recording interrupted'),b('Reopen phone',()=>send('close'),'hot full'));else if(s.tab==='Buddies'){
  v=nativeUI?h(NativeBuddies,{native,active:s.active,days:savedDays,onAchievements:()=>{setRunsHistory(true);setPlusView('achievements');set('tab','Runs');window.scrollTo(0,0)},onMap:()=>{try{localStorage.setItem(buddyMapVisibilityKey,'true')}catch{}setRunsHistory(false);setPlusView(null);set('tab','Runs');window.scrollTo(0,0)},onReplay:day=>{setGroupReplayId(sessionKey(day));dispatch({type:'history',session:sessionKey(day)});window.scrollTo(0,0)}}):
    h(BuddiesScreen,{profileId,ownParty,joinedParty,active:s.active,invitations,buddies,
    onReply:respond,onEdit:editBuddies,onFind:()=>{set('tab','Runs');window.scrollTo(0,0)}});
}else if(s.tab==='RunsDay'||(s.tab==='Runs'&&s.active&&!runsHistory)){
  const active=s.tab==='Runs'||(s.selected==='active'&&s.active);
  const day=active?native?.session||s.d:historyDays.find(entry=>sessionKey(entry)===s.selected);
  v=h('div',null,b([icon('back'),'History'],()=>{setRunsHistory(true);set('tab','Runs');window.scrollTo(0,0)},'history-back'),
    day&&h(SessionRuns,{key:day.id||day.endedAt||'active',day,native,active,groupReplay:!active&&groupReplayId===sessionKey(day)}),
    nativeUI&&!active&&day?.id&&day.endedAt&&b('Delete session',()=>setDeleteDay(day),'delete-saved-session'));
}else if(s.tab==='Runs'&&!s.active&&!runsHistory&&nativeUI&&native?.buddy?.selectedGroup&&
         native?.startResort&&native.buddy.roster?.liveSessions?.some(room=>room.id===native.buddy.selectedGroup&&
           room.joined&&sameSessionResort(room.resort,native.startResort.key||native.startResort.name))){
  const match=native.startResort;
  const day={id:'buddy:'+native.buddy.selectedGroup,resort:match.key||match.name,match,runs:[],
    movementMode:match.key==='marshall-hill'};
  v=h('div',null,b([icon('back'),'History'],()=>{setRunsHistory(true);window.scrollTo(0,0)},'history-back'),
    h(SessionRuns,{key:day.id,day,native,active:true,buddyOnly:true}));
}else if(s.tab==='Runs'&&plusView){
  v=plusView==='stats'?h(PlusExperience.Stats,{days:savedDays,onClose:()=>setPlusView(null)}):plusView==='achievements'?h(PlusExperience.Achievements,{native,days:savedDays,onClose:()=>setPlusView(null)}):h(PlusExperience.OfflineMaps,{native,onClose:()=>setPlusView(null)});
}else if(s.tab==='Runs'){
  const total=savedDays.filter(day=>day.mode!=='demo').reduce((a,x)=>({
    runs:a.runs+(x.runs?.length||0),mi:a.mi+(x.mi||0),ft:a.ft+(x.ft||0)
  }),{runs:0,mi:0,ft:0});
  const days=new Set(savedDays.filter(day=>day.mode!=='demo'&&day.endedAt).map(day=>toSkiDate(day.endedAt)));
  v=h('div',null,title('Runs'),
    h(RunMetrics,{days:days.size,...total}),
    h('div',{className:'plus-tools'},h('button',{'data-feature-tier':'plus',onClick:()=>setPlusView('stats')},icon('bars'),h('span',null,'Stats'),h(PlusExperience.Badge)),h('button',{'data-feature-tier':'plus',onClick:()=>setPlusView('offline')},icon('mountain'),h('span',null,'Offline maps'),h(PlusExperience.Badge))),
    native?.plusPreview&&h('button',{className:'achievement-launch','data-feature-tier':'plus',onClick:()=>setPlusView('achievements')},h('span',{className:'achievement-launch-art','aria-hidden':true}),h('b',null,'Achievements'),h(PlusExperience.Badge),icon('next')),
    native?.marshall?.watching&&h('p',{className:'resort-location-status',role:'status'},native.marshall.status),
    h('h3',null,'Sessions'),
    h('div',{className:'history-list'},
      s.active&&h('button',{className:'history-row current-session-row',onClick:()=>{setRunsHistory(false);window.scrollTo(0,0)}},
        h(HistoryThumbnail,{resort:skiResorts[native?.session?.resort]}),
        h('span',{className:'history-info'},h('b',null,'Current session'),h('small',null,'In progress')),icon('next')),
      ...historyDays.map(day=>{
        const resort=skiResorts[day.resort];
        const dayRuns=day.example?resort.runs:day.runs||[];
        const miles=day.example?dayRuns.reduce((sum,run)=>sum+parseFloat(run.distance),0):day.mi||0;
        return h('button',{className:'history-row',key:sessionKey(day),
          onClick:()=>{setGroupReplayId(null);dispatch({type:'history',session:sessionKey(day)});window.scrollTo(0,0)}},
          h(HistoryThumbnail,{resort}),
          h('span',{className:'history-info'},
            h('b',null,resort?.name||(day.movementMode?'Marshall Hills':day.match?.name)||'Ski Session'),
            h('small',null,((day.mode==='live'||day.movementMode)&&!dayRuns.length?'GPS track':dayRuns.length+(dayRuns.length===1?' run':' runs'))+
              ' · '+miles.toFixed(2)+' mi'+(day.example||day.mode==='demo'?' · Sample':'')),
            h('small',null,historyDate(day))),
          icon('next'));
      })));
}else if(s.tab==='Profile'){
  v=nativeUI?h(NativeProfile,{native,active:s.active}):h('div',null,title('Profile'),
    h('div',{className:'panel preferences'},
      h('label',{className:'line'},h('span',null,icon('user'),'Prototype profile'),
        h('select',{value:profileId,onChange:event=>changeProfile(event.target.value)},
          ...buddyProfiles.map(profile=>h('option',{key:profile.id,value:profile.id},profile.name))))),
    b('Developer Tools',()=>set('tab','Simulator'),'full'));
}else if(welcome){
  v=h('div',{className:'welcome'},
    h('div',{className:'welcome-artwork'},
      h('img',{src:'ski-hero.webp',alt:'A skier in an orange jacket carving through snow below blue alpine peaks',fetchPriority:'high'}),
      brand(tapLogo)),
    h('div',{className:'welcome-content'},
      h('h1',null,'Track, Analyze,',h('br'),'Relive Your Ski Days'),
      h('div',{className:'welcome-features'},
        ...[['route','Runs'],['speed','Speed'],['session','Vertical'],['pin','Maps']].map(([symbol,label])=>
          h('div',{className:'welcome-feature',key:label},icon(symbol),label))),
      b([h('span',{key:'icon'},icon('play')),'Start Ski Session'],
        chooseSession,'hot welcome-start'),
      h(ResortLocationControls,{lookup})));
}else{
  v=h('div',null,
    h('div',{className:'status'},icon('phone'),
      h('div',null,h('b',null,h('span',{className:'recording-dot'+(s.paused?' paused':''),'aria-hidden':true}),recordingDeviceLabel(native)),
        h('small',null,s.paused?'Paused':nativeUI?(native?.status||'Waiting for GPS…'):'Simulated ski day in progress'))),
    nativeUI?h(LiveSpeedGauge,{speed:d.speed,sampleAt:d.speedSampleAt,paused:s.paused}):speedGauge(s.paused?0:d.speed),stats(d,nativeUI&&!native?.webPreview),
    b('End Session',()=>send('end'),'hot full'),
    b(s.paused?'Resume':'Pause',()=>set('paused',!s.paused),'full session-pause'),
    native?.plusPreview&&!d.movementMode&&h(PlusExperience.SessionMetrics,{day:d}));
}

const recording=s.active&&s.tab==='Session';
const currentTab=s.tab==='RunsDay'?'Runs':s.tab;
const tabs=[['Session','session'],['Runs','route'],['Buddies','buddies'],['Profile','user']];
return h('div',{className:(welcome?'welcome-shell':'app-shell'+(recording?' recording-shell':''))+(nativeUI?' native-shell':'')},
  !welcome&&h('header',{className:'app-header'},brand()),
  window.SlopeInternal?.Banner&&h(window.SlopeInternal.Banner,{native}),
  h('main',{className:recording?'dark':''},v),
  h(AppFeedback,{profile:native?.profile?.status,profileRevision:native?.profile?.revision,history:native?.historyStatus,historyCount:s.history.length,
    buddy:native?.buddy?.sessionStatus,message:buddyMessage||
      (native?.status?.startsWith('Session ended after')?native.status:null)||native?.notice||
      (/saved to Keychain|Could not save the pin/.test(native?.marshall?.status)?native.marshall.status:null)}),
  nativeUI&&native?.resortRequiredMessage&&h(BuddyMessageDialog,{title:'Ski resort required',onClose:()=>nativeCommand('dismissResortRequired')},
    h('p',null,native.resortRequiredMessage),
    h('div',{className:'buddy-picker-actions'},
      h('button',{type:'button',onClick:()=>nativeCommand('dismissResortRequired')},'OK'),
      h('button',{className:'hot',type:'button',onClick:()=>nativeCommand('dismissResortRequired','check')},'Check location'))),
  nativeUI&&native?.marshallSetup&&h(BuddyMessageDialog,{title:'Marshall Hills',onClose:()=>nativeCommand('marshallSetupAction','cancel')},
    h('p',null,native.marshall?.pin?'Pin saved. Set the two driveway points to align the Runs map. Your Apple devices can sync both points with iCloud Keychain.':'At home, save the pin once. If you already saved it elsewhere, wait for iCloud Keychain to sync.'),
    native.marshall?.pin?h('div',{className:'buddy-picker-actions'},h('button',{type:'button',onClick:()=>nativeCommand('marshallSetupAction','entrance')},'Save GPS at driveway entrance'),h('button',{type:'button',onClick:()=>nativeCommand('marshallSetupAction','house')},'Save GPS at house end')):
      h('button',{className:'hot full',type:'button',onClick:()=>nativeCommand('marshallSetupAction','pin')},'Use my current location'),
    h('button',{className:'full',type:'button',onClick:()=>nativeCommand('marshallSetupAction','cancel')},'Cancel')),
  nativeUI&&native?.plusPreview&&h(PlusExperience.AchievementMemory,{native,days:savedDays}),
  nativeUI&&native?.plusPreview&&h(PlusExperience.CompetitionNotice,{native}),
  nativeUI&&h(BuddyInviteToast,{native,onBuddies:s.tab==='Buddies',onProfile:()=>{set('tab','Profile');window.scrollTo(0,0)}}),
  deleteDay&&h(DeleteSessionPrompt,{day:deleteDay,onClose:()=>setDeleteDay(null),onDelete:()=>{
    nativeCommand('deleteSavedSession',deleteDay.id);setDeleteDay(null);
  }}),
  canContinueAtResort(continueDay,native?.startResort)&&h(SameDaySessionChoice,{
    day:continueDay,onClose:()=>setContinueDay(null),
    onChoose:id=>{resumeId.current=id;setContinueDay(null);openStartPicker()}}),
  pickBuddies&&(nativeUI?h(NativeStartPicker,{native,onStart:startWithBuddies,onClose:()=>setPickBuddies(false)}):
    h(BuddyPicker,{profileId,onStart:startWithBuddies,onClose:()=>setPickBuddies(false)})),
  h('nav',{className:'nav','aria-label':'Main navigation'},
    ...tabs.map(([tab,symbol])=>{
      const notify=tab==='Buddies'&&hasBuddyUpdate;
      return h('button',{key:tab,onClick:()=>{if(tab==='Runs'){setRunsHistory(false);setPlusView(null)}set('tab',tab);window.scrollTo(0,0)},'aria-current':currentTab===tab?'page':undefined,
        'aria-label':tab,'aria-describedby':notify?'buddy-invite-activity':undefined},
        icon(symbol),tab,notify&&h('span',{className:'buddy-inbox-dot',id:'buddy-invite-activity','aria-label':'New invite activity'}));
    })),
  nativeUI&&h(BuddySafetyAlert,{buddy:native?.buddy,sessionVisible:s.tab==='Session',onOpenSession:()=>{set('tab','Session');window.scrollTo(0,0)}}));
}
ReactDOM.createRoot(document.getElementById('root')).render(h(App));
if(!window.slopeNative&&'serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});


