/* Plus experience preview. No billing, entitlements or changes to recording. */
const PlusExperience=(()=>{
  const n=v=>Number.isFinite(v)&&v>=0?v:0;
  const fmt=(v,d=0)=>n(v).toLocaleString('en-US',{maximumFractionDigits:d,minimumFractionDigits:d});
  const seasonOf=value=>{const d=new Date(value);if(!Number.isFinite(d.getTime()))return null;const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'numeric'}).formatToParts(d);const y=Number(parts.find(p=>p.type==='year').value),m=Number(parts.find(p=>p.type==='month').value);return m>=7?y:y-1};
  const seasonLabel=y=>y+'–'+String(y+1).slice(-2);
  const realDays=days=>days.filter(d=>d.endedAt&&seasonOf(d.endedAt)!==null&&!d.example&&d.mode!=='demo'&&!d.movementMode&&d.resort!=='marshall-hill');
  function summarize(days){
    const sum={sessions:days.length,days:new Set(days.map(d=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(d.endedAt)))).size,runs:0,mi:0,ft:0,top:0,sec:0,resorts:new Set(),bestRun:0,bestVertical:0,bestDistance:0,bestRuns:0};
    for(const d of days){sum.runs+=d.runs?.length||0;sum.mi+=n(d.mi);sum.ft+=n(d.ft);sum.top=Math.max(sum.top,n(d.top));sum.sec+=n(d.sec);if(d.match?.key||d.resort)sum.resorts.add(d.match?.key||d.resort);sum.bestVertical=Math.max(sum.bestVertical,n(d.ft));sum.bestDistance=Math.max(sum.bestDistance,n(d.mi));sum.bestRuns=Math.max(sum.bestRuns,d.runs?.length||0);for(const r of d.runs||[])sum.bestRun=Math.max(sum.bestRun,n(r.mi))}
    return {...sum,resorts:sum.resorts.size};
  }
  // Downhill-only elapsed time; do not interpolate across pauses, lifts or GPS gaps.
  function timeline(segments){
    let total=0,leg=0;const intervals=[];
    for(const segment of segments||[]){
      leg++;
      const points=segment.filter(p=>Number.isFinite(p.longitude)&&Number.isFinite(p.latitude));
      for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i];const delta=(Number(b.time)-Number(a.time))/1000;const duration=Number.isFinite(delta)&&delta>0?delta:1; if(duration>45){leg++;continue;}
        intervals.push({a,b,start:total,end:total+duration,leg});total+=duration;}
    }return {intervals,total};
  }
  function positionAt(route,t){
    if(!route.total)return null;
    const seconds=Math.max(0,Math.min(route.total,t));let low=0,high=route.intervals.length-1;while(low<high){const mid=(low+high)>>1;if(route.intervals[mid].end<seconds)low=mid+1;else high=mid}
    const p=route.intervals[low],f=Math.max(0,Math.min(1,(seconds-p.start)/(p.end-p.start)));
    return [p.a.longitude+(p.b.longitude-p.a.longitude)*f,p.a.latitude+(p.b.latitude-p.a.latitude)*f];
  }
  const metric=(label,value,unit='')=>h('div',{className:'plus-metric',key:label},h('span',null,label),h('strong',null,value,unit&&h('small',null,' '+unit)));
  function recapImage(label,stats){
    const canvas=document.createElement('canvas');canvas.width=900;canvas.height=1120;
    const ctx=canvas.getContext('2d');if(!ctx)return null;
    const bg=ctx.createLinearGradient(0,0,900,1120);bg.addColorStop(0,'#093963');bg.addColorStop(1,'#146e9e');ctx.fillStyle=bg;ctx.fillRect(0,0,900,1120);
    ctx.fillStyle='#d9eefb';ctx.beginPath();ctx.moveTo(0,250);ctx.lineTo(190,70);ctx.lineTo(310,175);ctx.lineTo(480,32);ctx.lineTo(690,220);ctx.lineTo(815,115);ctx.lineTo(900,210);ctx.lineTo(900,0);ctx.lineTo(0,0);ctx.closePath();ctx.globalAlpha=.18;ctx.fill();ctx.globalAlpha=1;
    const text=(value,x,y,size,color='white',weight=700)=>{ctx.font=weight+' '+size+'px system-ui';ctx.fillStyle=color;ctx.textAlign='center';ctx.fillText(value,x,y)};
    text('SlopeBuddy',450,145,54,'#ffc18b',850);text(label+' ski recap',450,225,52);text(fmt(stats.ft),450,380,120);text('feet of vertical',450,438,40,'#d8edf6',500);
    const cards=[['Ski days',fmt(stats.days)],['Runs',fmt(stats.runs)],['Distance',fmt(stats.mi,1)+' mi'],['Resorts',fmt(stats.resorts)]];
    cards.forEach(([label,value],i)=>{const x=70+(i%2)*395,y=510+Math.floor(i/2)*200;ctx.fillStyle='#fff';ctx.beginPath();ctx.roundRect(x,y,365,168,22);ctx.fill();text(label,x+182,y+53,31,'#47667d',600);text(value,x+182,y+119,55,'#123754',800)});
    text('slope-buddy.com',450,1035,35,'#d8edf6',600);
    return canvas.toDataURL('image/png');
  }
  function Stats({days,onClose}){
    const all=realDays(days),current=seasonOf(Date.now()),seasons=[...new Set([current,...all.map(d=>seasonOf(d.endedAt))])].sort((a,b)=>b-a);
    const [scope,setScope]=React.useState(String(current)),[detail,setDetail]=React.useState('overview'),[message,setMessage]=React.useState('');
    const chosen=scope==='all'?all:all.filter(d=>seasonOf(d.endedAt)===Number(scope)),stats=summarize(chosen),previous=scope==='all'?null:summarize(all.filter(d=>seasonOf(d.endedAt)===Number(scope)-1)),label=scope==='all'?'Lifetime':seasonLabel(Number(scope));
    const comparison=(name,value,old,unit)=>h('div',{className:'plus-compare',key:name},h('b',null,name),h('div',{className:'plus-bar-row'},h('span',null,label),h('i',{style:{width:(Math.max(value,old)>0?value/Math.max(value,old)*100:0)+'%'}}),h('strong',null,fmt(value,unit==='mi'?1:0)+' '+unit)),h('div',{className:'plus-bar-row prior'},h('span',null,seasonLabel(Number(scope)-1)),h('i',{style:{width:(Math.max(value,old)>0?old/Math.max(value,old)*100:0)+'%'}}),h('strong',null,fmt(old,unit==='mi'?1:0)+' '+unit)));
    const share=async()=>{const text='My SlopeBuddy '+label+' recap ⛷️\n'+stats.days+' ski days · '+stats.runs+' runs\n'+fmt(stats.mi,1)+' miles · '+fmt(stats.ft)+' ft vertical\n'+stats.resorts+' resorts\nhttps://slope-buddy.com';try{if(window.slopeNative&&location.protocol==='slopebuddy:'){const image=recapImage(label,stats);window.slopeNative('shareRecap',text,{image});}else if(navigator.share)await navigator.share({text});else if(navigator.clipboard){await navigator.clipboard.writeText(text);setMessage('Recap copied.')}else setMessage('Sharing is not available on this device.')}catch(e){if(e.name!=='AbortError')setMessage('Could not share. Try again.')}};
    return h('section',{className:'plus-screen'},h('div',{className:'plus-header'},h('button',{className:'history-back',onClick:onClose},icon('back'),'Runs'),h('h2',null,'Your ski stats')),
      h('label',{className:'plus-field'},'Period',h('select',{value:scope,onChange:e=>setScope(e.target.value)},...seasons.map(y=>h('option',{key:y,value:String(y)},seasonLabel(y)+' season')),h('option',{value:'all'},'Lifetime'))),
      h('div',{className:'plus-tabs',role:'group','aria-label':'Statistics view'},...['overview','records','recap'].map(tab=>h('button',{key:tab,'aria-pressed':detail===tab,onClick:()=>setDetail(tab)},({overview:'Overview',records:'Personal bests',recap:'Recap'})[tab]))),
      !chosen.length?h('div',{className:'panel plus-empty'},icon('mountain'),h('h3',null,'Your mountain story starts here'),h('p',null,'Finish a ski session to see statistics for this period.')):
      detail==='overview'?h(React.Fragment,null,h('div',{className:'plus-metric-grid'},metric('Ski days',fmt(stats.days)),metric('Runs',fmt(stats.runs)),metric('Distance',fmt(stats.mi,1),'mi'),metric('Vertical',fmt(stats.ft),'ft'),metric('Resorts',fmt(stats.resorts)),metric('Time',fmt(stats.sec/3600,1),'hr')),previous&&h('div',{className:'panel plus-comparison'},h('h3',null,'Season comparison'),h('p',null,'Totals to date vs. the entire previous season.'),comparison('Runs',stats.runs,previous.runs,'runs'),comparison('Distance',stats.mi,previous.mi,'mi'),comparison('Vertical',stats.ft,previous.ft,'ft'))):
      detail==='records'?h('div',{className:'plus-metric-grid'},metric('Most runs in a session',fmt(stats.bestRuns)),metric('Longest run',fmt(stats.bestRun,2),'mi'),metric('Most vertical in a session',fmt(stats.bestVertical),'ft'),metric('Most distance in a session',fmt(stats.bestDistance,1),'mi'),metric('Recorded top speed',fmt(stats.top,1),'mph')):
      h('div',{className:'plus-recap'},h('span',{className:'plus-recap-brand'},'SlopeBuddy'),h('h2',null,label+' ski recap'),h('strong',{className:'plus-recap-number'},fmt(stats.ft)),h('span',null,'feet of vertical'),h('div',{className:'plus-metric-grid'},metric('Ski days',fmt(stats.days)),metric('Runs',fmt(stats.runs)),metric('Distance',fmt(stats.mi,1),'mi'),metric('Resorts',fmt(stats.resorts))),h('button',{className:'hot full',onClick:share},icon('share'),'Share recap'),message&&h('p',{role:'status'},message)));
  }
  const replayRateKey='slope-replay-rate-v1';
  const replayRates=[1,2,5,10,30,60,120];
  function readReplayRate(){try{const v=Number(localStorage.getItem(replayRateKey));return replayRates.includes(v)?v:5}catch{return 5}}
  function saveReplayRate(value){if(!replayRates.includes(value))return false;try{localStorage.setItem(replayRateKey,String(value))}catch{}return true}
  function replayRateOptions(rate,classic=false){return [...new Set([...(classic?replayRates:[1,2,5,10]),rate])].filter(v=>replayRates.includes(v)).sort((a,b)=>a-b)}
  function ClassicReplay({segments,onPosition,example=false,expanded=false,onCinematic,onClose}){
    const route=React.useMemo(()=>timeline(segments),[segments]);
    const [elapsed,setElapsed]=React.useState(0),[playing,setPlaying]=React.useState(false),[rate,setRate]=React.useState(readReplayRate);
    const pos=React.useRef(0),clock=React.useRef(null),callback=React.useRef(onPosition);callback.current=onPosition;
    React.useEffect(()=>{callback.current(positionAt(route,elapsed));},[route,elapsed]);
    React.useEffect(()=>{if(!playing)return;let frame;clock.current=null;const tick=now=>{if(clock.current!==null)pos.current=Math.min(route.total,pos.current+Math.min(0.1,(now-clock.current)/1000)*rate);clock.current=now;setElapsed(pos.current);if(pos.current>=route.total){setPlaying(false);return}frame=requestAnimationFrame(tick)};frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame)},[playing,rate,route]);
    React.useEffect(()=>()=>callback.current(null),[]);
    if(!route.total)return null;
    const clockText=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
    const changeRate=e=>{const v=Number(e.target.value);if(saveReplayRate(v))setRate(v)};
    const play=()=>{if(pos.current>=route.total){pos.current=0;setElapsed(0)}setPlaying(!playing)};
    const restart=()=>{setPlaying(false);pos.current=0;setElapsed(0)};
    const scrub=h('input',{type:'range',min:0,max:route.total,step:Math.min(1,route.total),value:elapsed,'aria-label':'Replay position',onChange:e=>{pos.current=Number(e.target.value);setElapsed(pos.current)}});
    const speed=h('select',{'aria-label':'Playback speed',value:rate,onChange:changeRate},...replayRateOptions(rate,true).map(v=>h('option',{key:v,value:v},v+'×')));
    if(expanded)return h('section',{className:'panel plus-replay replay-dock classic-dock','aria-label':'Session replay'},
      h('div',{className:'replay-dock-timeline'},h('span',null,clockText(elapsed)),scrub,h('span',null,clockText(route.total))),
      h('div',{className:'replay-dock-controls'},h('button',{className:'hot','aria-label':playing?'Pause':'Play',onClick:play},icon(playing?'stop':'play')),h('button',{'aria-label':'Restart',onClick:restart},icon('reset')),speed,onCinematic&&h('button',{onClick:onCinematic},'Cinema'),onClose&&h('button',{'aria-label':'Close replay',onClick:onClose},icon('close'))));
    return h('section',{className:'panel plus-replay','aria-label':'Session replay'},h('div',{className:'plus-replay-top'},h('b',null,example?'Sample replay':'Replay your runs'),h('span',null,clockText(elapsed)+' / '+clockText(route.total)),onClose&&h('button',{className:'cinematic-text',onClick:onClose},'Done')),scrub,h('div',{className:'plus-replay-controls'},h('button',{className:'hot',onClick:play},icon(playing?'stop':'play'),playing?'Pause':'Play'),h('button',{onClick:restart},'Restart'),h('label',null,'Speed ',speed)),h('small',null,example?'Sample route · illustrative timing.':'Downhill recording only; lifts and GPS gaps are skipped.'),onCinematic&&h('button',{onClick:onCinematic},'Return to Cinematic'));
  }
  // Cinematic playback uses the same downhill-only timeline as Classic.
  const colors=['#ff791a','#16d5ef','#d97dff','#f6d34d','#3be99a'];
  const validPoint=p=>p&&Number.isFinite(p.longitude)&&Math.abs(p.longitude)<=180&&Number.isFinite(p.latitude)&&Math.abs(p.latitude)<=90;
  function cinematicRoute(segments){
    const route=timeline(segments.map(s=>s.filter(validPoint)));
    // A camera follows the broad direction of a downhill leg, not individual slalom turns.
    const legs=new Map();
    for(const i of route.intervals){
      let leg=legs.get(i.leg);
      if(!leg){leg={a:i.a,b:i.b,farthest:i.b,distance:0};legs.set(i.leg,leg)}
      leg.b=i.b;
      const distance=Math.hypot((i.b.longitude-leg.a.longitude)*Math.cos(leg.a.latitude*Math.PI/180),i.b.latitude-leg.a.latitude);
      if(distance>leg.distance){leg.distance=distance;leg.farthest=i.b;}
    }
    for(const leg of legs.values()){
      const delta=p=>[(p.longitude-leg.a.longitude)*Math.cos(leg.a.latitude*Math.PI/180),p.latitude-leg.a.latitude];
      let [east,north]=delta(leg.b);
      if(Math.hypot(east,north)<.00009)[east,north]=delta(leg.farthest);
      leg.heading=Math.hypot(east,north)>=.00009?Math.atan2(-east,north)*180/Math.PI:null;
    }
    let vertical=0;
    for(const i of route.intervals){
      i.courseHeading=legs.get(i.leg).heading;
      i.vertical=vertical;
      if(Number.isFinite(i.a.elevation)&&Number.isFinite(i.b.elevation))vertical+=Math.max(0,i.a.elevation-i.b.elevation)*3.28084;
    }
    return route;
  }
  function sampleAt(route,t){
    if(!route.total)return null;
    t=Math.max(0,Math.min(route.total,t));let low=0,high=route.intervals.length-1;
    while(low<high){const mid=(low+high)>>1;if(route.intervals[mid].end<t)low=mid+1;else high=mid}
    const i=route.intervals[low],f=(t-i.start)/(i.end-i.start),lerp=k=>Number.isFinite(i.a[k])&&Number.isFinite(i.b[k])?i.a[k]+(i.b[k]-i.a[k])*f:null;
    return {index:low,f,position:[lerp('longitude'),lerp('latitude')],heading:[i.b.longitude-i.a.longitude,i.b.latitude-i.a.latitude],courseHeading:i.courseHeading,leg:i.leg,time:lerp('time'),speed:lerp('speed'),elevation:lerp('elevation'),vertical:i.vertical+(Number.isFinite(i.a.elevation)&&Number.isFinite(i.b.elevation)?Math.max(0,i.a.elevation-i.b.elevation)*3.28084*f:0)};
  }
  function sampleAtTime(route,time){
    if(!Number.isFinite(time)||!route.intervals.length)return null;
    let lo=0,hi=route.intervals.length-1;
    while(lo<hi){const mid=(lo+hi)>>1;if(route.intervals[mid].b.time<time)lo=mid+1;else hi=mid}
    const i=route.intervals[lo];if(!Number.isFinite(i.a.time)||!Number.isFinite(i.b.time)||i.b.time<=i.a.time||time<i.a.time||time>i.b.time)return null;
    return sampleAt(route,i.start+(time-i.a.time)/(i.b.time-i.a.time)*(i.end-i.start));
  }
  function routeFile(segments,resort,name){
    return {version:1,resort,name:String(name||'Skier').slice(0,40),segments:segments.map(s=>s.filter(validPoint).map(p=>({longitude:p.longitude,latitude:p.latitude,time:p.time,elevation:p.elevation,speed:p.speed})))};
  }
  function validateRouteFile(value,resort,own){
    if(value?.version!==1||value.resort!==resort||!Array.isArray(value.segments)||value.segments.length>1000||typeof value.name!=='string')throw Error('Choose a shared route from this resort.');
    let count=0,last=-Infinity;
    for(const s of value.segments){if(!Array.isArray(s))throw Error('Invalid route.');count+=s.length;if(count>50000)throw Error('Route is too large.');
      for(const p of s){if(!validPoint(p)||(p.speed!=null&&(!Number.isFinite(p.speed)||p.speed<0||p.speed>150))||(p.elevation!=null&&(!Number.isFinite(p.elevation)||Math.abs(p.elevation)>10000))||!Number.isFinite(p.time)||p.time<last||p.time<946684800000||p.time>4102444800000)throw Error('Route needs real, ordered timestamps.');last=p.time}}
    const route=cinematicRoute(value.segments);
    const first=own.intervals[0]?.a.time,end=own.intervals.at(-1)?.b.time;
    if(!Number.isFinite(first)||!Number.isFinite(end)||!route.total||!route.intervals.some(i=>i.b.time>=first&&i.a.time<=end))throw Error('These ski recordings do not overlap in time.');
    return {name:value.name.slice(0,40),route};
  }
  function Replay({segments,onPosition,onScene,onExport,onClose,example=false,expanded=false,resort='',name='You',runGroups=[],focus=null,onRunSelect,exportStatus=''}){
    const [classic,setClassic]=React.useState(false),[consent,setConsent]=React.useState(''),[more,setMore]=React.useState(false),[highlightRate,setHighlightRate]=React.useState(null);
    const [elapsed,setElapsed]=React.useState(0),[playing,setPlaying]=React.useState(false),[rate,setRate]=React.useState(readReplayRate),[mode,setMode]=React.useState('cinematic'),[speedColor,setSpeedColor]=React.useState(true),[friends,setFriends]=React.useState([]),[notice,setNotice]=React.useState('');
    const routeKey=segments.map(s=>[s.length,s[0]?.time,s.at(-1)?.time,s[0]?.longitude,s.at(-1)?.longitude,s[0]?.latitude,s.at(-1)?.latitude].join(':')).join('|');
    const route=React.useMemo(()=>cinematicRoute(segments),[routeKey]),pos=React.useRef(0),clock=React.useRef(null),lastScene=React.useRef(onScene);lastScene.current=onScene;
    React.useEffect(()=>{pos.current=0;setElapsed(0);setPlaying(false);setHighlightRate(null)},[routeKey,focus]);
    React.useEffect(()=>{setMore(false)},[expanded]);
    React.useEffect(()=>{if(classic){onScene({type:'clear'});return}onScene({type:'routes',routes:[{name:'You',color:colors[0],intervals:route.intervals},...friends.map((f,i)=>({name:f.name,color:colors[i+1],intervals:f.route.intervals}))]});return()=>lastScene.current({type:'clear'})},[route,friends,classic]);
    const sample=sampleAt(route,elapsed);
    React.useEffect(()=>{if(classic||!sample)return;const peers=mode==='buddies'?friends.map(f=>sampleAtTime(f.route,sample.time)):[];onScene({type:'frame',mode,speedColor,elapsed,total:route.total,sample,peers,playing})},[elapsed,mode,speedColor,playing,route,friends,classic]);
    React.useEffect(()=>{if(!playing||classic)return;let frame;clock.current=null;const tick=now=>{if(clock.current!==null)pos.current=Math.min(route.total,pos.current+Math.min(.12,(now-clock.current)/1000)*(highlightRate??rate));clock.current=now;setElapsed(pos.current);if(pos.current>=route.total){setPlaying(false);setHighlightRate(null);return}frame=requestAnimationFrame(tick)};frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame)},[playing,rate,highlightRate,route,classic]);
    const restart=()=>{pos.current=0;setElapsed(0);setPlaying(false);setHighlightRate(null)};
    const changeRate=e=>{const v=Number(e.target.value);if(saveReplayRate(v)){setRate(v);setHighlightRate(null)}};
    const play=()=>{if(pos.current>=route.total){pos.current=0;setElapsed(0)}if(playing)setHighlightRate(null);setPlaying(!playing)};
    const importFile=async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;try{if(file.size>6e6||friends.length>=4)throw Error('Add up to four buddy routes under 6 MB each.');const item=validateRouteFile(JSON.parse(await file.text()),resort,route);setFriends(old=>[...old,item]);setMode('buddies');setNotice('Buddy route added.')}catch(error){setNotice(error.message||'Could not open route.')}};
    const shareRoute=()=>{setConsent('');if(example||!route.total)return;const json=JSON.stringify(routeFile(segments,resort,name));if(json.length>6e6){setNotice('Select an individual run to share a smaller file.');return}if(window.slopeNative)window.slopeNative('shareReplayRoute','',{json});else{const url=URL.createObjectURL(new Blob([json],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='SlopeBuddy-route.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}};
    const startExport=()=>{setConsent('');setMore(false);pos.current=0;setElapsed(0);setHighlightRate(Math.max(1,route.total/15));setPlaying(true);onExport?.()};
    const clockText=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
    if(!route.total)return null;
    if(classic)return h(ClassicReplay,{segments,onPosition,example,expanded,onCinematic:()=>{setRate(readReplayRate());setClassic(false)},onClose});
    const metricStrip=h('div',{className:'cinematic-metrics'},...[[sample?.speed==null?'—':fmt(sample.speed*2.23694,1),'mph'],[sample?.elevation==null?'—':fmt(sample.elevation*3.28084),'ft elevation'],[sample?.elevation==null?'—':fmt(sample.vertical),'ft descent']].map(([value,label])=>h('div',{key:label},h('strong',null,value),h('small',null,label))));
    const modeButtons=h('div',{className:'cinematic-modes',role:'group','aria-label':'Camera mode'},...Object.entries({cinematic:'Cinema',follow:'Follow',flyover:'Flyover',overhead:'Overhead',buddies:'Buddies'}).map(([key,text])=>h('button',{key,'aria-pressed':mode===key,onClick:()=>setMode(key)},text)));
    const runSelector=runGroups.length>1&&h('label',{className:'cinematic-run'},'Run',h('select',{value:focus==null?'all':String(focus),onChange:e=>onRunSelect?.(e.target.value==='all'?null:Number(e.target.value))},h('option',{value:'all'},'Full day'),...runGroups.map((r,i)=>h('option',{key:i,value:i},r.name||'Run '+(i+1)))));
    const options=h('div',{className:'cinematic-options'},h('label',null,h('input',{type:'checkbox',checked:speedColor,onChange:e=>setSpeedColor(e.target.checked)}),' Speed colors'),h('button',{onClick:()=>{if(mode==='buddies'&&friends.length)setConsent('video');else startExport()}},'Export 15s video'));
    const buddyOptions=mode==='buddies'&&h('div',{className:'cinematic-buddies'},h('small',null,'Add only routes buddies chose to share from the same resort and time. No routes are uploaded.'),h('label',{className:'cinematic-file'},'Add buddy route',h('input',{type:'file',accept:'.json,application/json',onChange:importFile,disabled:example||friends.length>=4})),!example&&h('button',{onClick:()=>setConsent('route')},'Share my route file'),...friends.map((f,i)=>h('div',{key:i},h('span',{style:{color:colors[i+1]}},'● '),f.name,h('button',{onClick:()=>setFriends(old=>old.filter((_,j)=>j!==i))},'Remove'))));
    const confirmation=consent&&h('div',{className:'cinematic-consent',role:'group','aria-label':'Confirm sharing'},h('b',null,consent==='route'?'Share this GPS recording?':'Share a buddy highlight?'),h('small',null,consent==='route'?'The person you choose will receive exact GPS coordinates and timestamps and can keep a copy.':'Make sure everyone whose shared route appears agrees to the video.'),h('div',{className:'plus-replay-controls'},h('button',{onClick:()=>setConsent('')},'Cancel'),h('button',{className:'hot',onClick:consent==='route'?shareRoute:startExport},consent==='route'?'Share route':'Export video')));
    const status=(notice||exportStatus)&&h('small',{role:'status'},exportStatus||notice);
    const disclaimer=h('small',null,example?'Sample timing; recorded speed and elevation are unavailable.':'Downhill GPS only · chairlifts, pauses and gaps skipped.');
    const speed=h('select',{'aria-label':'Playback speed',value:rate,onChange:changeRate},...replayRateOptions(rate).map(v=>h('option',{key:v,value:v},v+'×')));
    const scrub=h('input',{type:'range',min:0,max:route.total,step:Math.min(.25,route.total),value:elapsed,'aria-label':'Replay position',onChange:e=>{pos.current=Number(e.target.value);setElapsed(pos.current)}});
    const classicButton=h('button',{className:'cinematic-text',onClick:()=>{restart();setClassic(true)}},'Classic');
    if(expanded)return h('section',{className:'panel plus-replay replay-dock','aria-label':'Cinematic replay'},
      more&&h('div',{className:'replay-more-panel panel','aria-label':'Replay options'},h('div',{className:'plus-replay-top'},h('b',null,'Replay options'),classicButton,h('button',{className:'cinematic-text',onClick:()=>setMore(false)},'Done')),metricStrip,runSelector,options,buddyOptions,confirmation,status,disclaimer),
      h('div',{className:'replay-dock-timeline'},h('span',null,clockText(elapsed)),scrub,h('span',null,clockText(route.total))),
      h('div',{className:'replay-dock-controls'},h('button',{className:'hot','aria-label':playing?'Pause':'Play',onClick:play},icon(playing?'stop':'play')),h('button',{'aria-label':'Restart',onClick:restart},icon('reset')),speed,
        h('select',{'aria-label':'Camera mode',value:mode,onChange:e=>setMode(e.target.value)},...Object.entries({cinematic:'Cinema',follow:'Follow',flyover:'Flyover',overhead:'Overhead',buddies:'Buddies'}).map(([value,label])=>h('option',{key:value,value},label))),
        h('button',{'aria-label':'Replay options','aria-expanded':more,onClick:()=>setMore(v=>!v)},'•••'),h('button',{'aria-label':'Close replay',onClick:onClose},icon('close'))),
      !more&&status&&h('span',{className:'replay-dock-status',role:'status'},exportStatus||notice));
    return h('section',{className:'panel plus-replay cinematic-replay','aria-label':'Cinematic replay'},
      h('div',{className:'plus-replay-top'},h('b',null,example?'Sample replay':'Cinematic replay'),h('div',{className:'replay-header-actions'},classicButton,h('button',{className:'cinematic-text',onClick:onClose},'Done'))),
      metricStrip,modeButtons,runSelector,
      h('div',{className:'plus-replay-top'},h('span',null,clockText(elapsed)),h('span',null,clockText(route.total))),scrub,
      h('div',{className:'plus-replay-controls'},h('button',{className:'hot',onClick:play},icon(playing?'stop':'play'),playing?'Pause':'Play'),h('button',{onClick:restart},'Restart'),speed),
      options,buddyOptions,confirmation,status,disclaimer);
  }
  function Leaderboard({native}){
    const buddy=native?.buddy,roster=buddy?.roster,room=roster?.liveSessions?.find(r=>r.id===buddy.selectedGroup&&r.joined);
    const [metricKey,setMetric]=React.useState('ft'),[open,setOpen]=React.useState(false),[busy,setBusy]=React.useState(false);
    if(!room)return null;
    const own=roster?.statsSharing===true,rows=(roster?.sessionStats||[]).filter(x=>Number.isFinite(x[metricKey])).sort((a,b)=>b[metricKey]-a[metricKey]||a.name.localeCompare(b.name)),units={ft:' ft',mi:' mi',runs:' runs'};
    return h('section',{className:'panel plus-leaderboard'},h('button',{className:'plus-section-button','aria-expanded':open,onClick:()=>setOpen(!open)},h('span',null,icon('bars'),'Buddy leaderboard'),icon(open?'close':'next')),
      open&&h(React.Fragment,null,h('p',null,'Compare your recorded totals with buddies in this session. Sharing is optional and stops when location sharing stops.'),h('button',{className:own?'full':'hot full',disabled:busy||(!own&&!buddy.sharing),onClick:()=>{setBusy(true);nativeCommand('setStatsSharing',own?'no':'yes');setTimeout(()=>setBusy(false),1200)}},own?'Stop sharing my stats':'Share my stats'),!buddy.sharing&&h('small',null,'Turn on buddy location sharing to participate.'),h('div',{className:'plus-tabs',role:'group','aria-label':'Leaderboard metric'},...Object.entries({ft:'Vertical',mi:'Distance',runs:'Runs'}).map(([key,label])=>h('button',{key,'aria-pressed':metricKey===key,onClick:()=>setMetric(key)},label))),
      rows.length?h('ol',{className:'plus-ranking'},...rows.map((r,i)=>h('li',{key:r.id},h('span',{className:'plus-rank'},i+1),h('b',null,r.name+(r.id===roster.selfID?' (You)':'')),h('strong',null,fmt(r[metricKey],metricKey==='mi'?1:0)+units[metricKey])))):h('p',{className:'plus-empty'},'No live shared stats yet.')));
  }
  function OfflineMaps({native,onClose}){
    const [query,setQuery]=React.useState(''),[catalog,setCatalog]=React.useState(null),[saved,setSaved]=React.useState([]),[busy,setBusy]=React.useState(''),[message,setMessage]=React.useState('');
    const actual=!!window.slopeNative&&location.protocol==='slopebuddy:';
    async function refresh(){const [manifest,list]=await Promise.all([loadSharedMapManifest(native?.mapLibraryRevision),nativeMapData('offlineList')]);setCatalog(manifest?.maps||[]);setSaved(list?.maps||[])}
    React.useEffect(()=>{if(!actual){setCatalog([]);return}refresh().catch(()=>{setCatalog([]);setMessage('Could not load offline maps. Try again.')})},[native?.mapLibraryRevision]);
    async function change(item,remove){setBusy(item.id);setMessage('');try{const result=await nativeMapData(remove?'offlineRemove':'offlineSave',{id:item.id,revision:item.revision});if(!result?.ok)throw Error('Could not complete');await refresh();setMessage(remove?'Download removed.':'Map ready for offline use.')}catch{setMessage('Could not '+(remove?'remove':'download')+' this map. Please try again.')}finally{setBusy('')}}
    const savedIDs=new Set(saved.map(x=>x.id)),results=(catalog||[]).filter(x=>!savedIDs.has(x.id)&&!['sugar','beech','marshall-hill'].includes(x.appId)&&query.trim()&&(x.area?.[0]||x.id).toLowerCase().includes(query.trim().toLowerCase())).slice(0,35);
    const row=(item,isSaved)=>h('div',{className:'plus-offline-row',key:item.id},h('div',null,h('b',null,item.name||item.area?.[0]||item.id),isSaved&&h('small',null,'Downloaded · '+fmt(item.bytes/1048576,1)+' MB')),h('button',{disabled:!!busy,className:isSaved?'':'hot',onClick:()=>change(item,isSaved)},busy===item.id?'Working…':isSaved?'Remove':'Download'));
    return h('section',{className:'plus-screen'},h('div',{className:'plus-header'},h('button',{className:'history-back',onClick:onClose},icon('back'),'Runs'),h('h2',null,'Offline maps')),h('p',null,'Save an approved 3D resort map before your trip. GPS tracking works without cellular data; live buddy locations need a connection.'),!actual?h('div',{className:'panel'},'Map downloads are available in the native iPhone and iPad app.'):h(React.Fragment,null,h('label',{className:'plus-field'},'Find a resort',h('input',{type:'search',placeholder:'Search resort name',value:query,onChange:e=>setQuery(e.target.value)})),message&&h('p',{role:'status',className:'plus-message'},message),h('h3',null,'Downloaded maps'),h('div',{className:'panel plus-downloads'},saved.length?saved.map(x=>row(x,true)):h('p',null,'No maps downloaded yet.'),h('small',null,'Sugar Mountain and Beech Mountain 3D maps are included with the app.')),query.trim()&&h(React.Fragment,null,h('h3',null,'Available maps'),h('div',{className:'panel plus-downloads'},catalog===null?'Loading…':results.length?results.map(x=>row(x,false)):'No matching approved resorts.'))));
  }
  return {readReplayRate,saveReplayRate,replayRateOptions,seasonOf,realDays,summarize,timeline,positionAt,cinematicRoute,sampleAt,sampleAtTime,validateRouteFile,routeFile,Stats,Replay,Leaderboard,OfflineMaps};
})();
if(typeof module!=='undefined')module.exports=PlusExperience;
