/* Plus experience preview. No billing, entitlements or changes to recording. */
const PlusExperience=(()=>{
  // Presentation only: no authentication, store purchase, or access checks.
  function Badge(){return h('span',{className:'plus-feature-label','aria-label':'Plus premium feature'},'PLUS')}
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
  // Career badges never reset; a season badge has its own immutable season key.
  function achievementCollection(days,career={},earned={},now=Date.now()){
    const dates=new Set(),resorts=new Set(),seasons=new Map(),unlocked={},buddyIDs=new Set(),buddyDays=new Set();
    const totals={days:0,runs:0,mi:0,ft:0,resorts:0,skiHours:0,skiBuddies:0,buddyDays:0,groupSize:0};
    const defs=[
      ['first-tracks','First Tracks','Record your first ski day.','','days',1],
      ['five-runs','Five Down','Complete five downhill runs.','','runs',5],
      ['ten-miles','Mountain Miles','Ski ten miles in total.','','mi',10],
      ['vertical-5000','Vertical Venture','Ski 5,000 feet of vertical in total.','','ft',5000],
      ['century-club','Century Club','Complete 100 lifetime runs.','','runs',100],
      ['everest-club','Everest Club','Ski 29,032 feet of cumulative vertical.','','ft',29032],
      ['mountain-explorer','Mountain Explorer','Ski at ten different resorts.','','resorts',10],
      ['runs-25','Quarter Century','Complete 25 lifetime runs.','','runs',25],
      ['runs-50','Half Century','Complete 50 lifetime runs.','','runs',50],
      ['runs-250','Mountain Regular','Complete 250 lifetime runs.','','runs',250],
      ['runs-500','Mountain Legend','Complete 500 lifetime runs.','','runs',500],
      ['miles-25','Twenty-Five Miles','Ski 25 lifetime miles.','','mi',25],
      ['miles-100','Hundred Mile Club','Ski 100 lifetime miles.','','mi',100],
      ['vertical-10000','Ten Thousand Feet','Accumulate 10,000 vertical feet.','','ft',10000],
      ['vertical-50000','Fifty Thousand Feet','Accumulate 50,000 vertical feet.','','ft',50000],
      ['vertical-100000','Six Figures','Accumulate 100,000 vertical feet.','','ft',100000],
      ['vertical-250000','Quarter Million','Accumulate 250,000 vertical feet.','','ft',250000],
      ['days-5','High Five','Record five different ski days.','','days',5],
      ['resorts-3','Mountain Hopper','Ski at three different resorts.','','resorts',3],
      ['ski-hour','Hour on Snow','Record one hour of estimated moving downhill time.','','skiHours',1],
      ['ski-hours-10','Ten Hours on Snow','Record ten hours of estimated moving downhill time.','','skiHours',10],
      ['first-ski-buddy','Better Together','Share a mountain ski session with a buddy.','','skiBuddies',1],
      ['ski-buddies-5','Mountain Friends','Share mountain sessions with five different buddies.','','skiBuddies',5],
      ['ski-buddies-10','Social Skier','Share mountain sessions with ten different buddies.','','skiBuddies',10],
      ['buddy-days-5','The Regular Crew','Ski with buddies on five different days.','','buddyDays',5],
      ['group-three','The Four Pack','Share one ski session with three different buddies.','','groupSize',3]
    ];
    const seen=new Set(),dayFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
    for(const d of realDays(days).filter(d=>d.runs?.length&&(d.match?.key||d.resort)&&d.match?.key!=='marshall-hill').sort((a,b)=>new Date(a.endedAt)-new Date(b.endedAt))){
      if(d.id&&seen.has(d.id))continue;if(d.id)seen.add(d.id);
      const time=new Date(d.endedAt).getTime(),date=dayFormat.format(new Date(time)),year=seasonOf(time);
      dates.add(date);resorts.add(d.match?.key||d.resort);
      totals.days=dates.size;totals.resorts=resorts.size;totals.runs+=d.runs.length;totals.mi+=n(d.mi);totals.ft+=n(d.ft);
      totals.skiHours+=Math.min(n(d.skiingSeconds),n(d.sec))/3600;
      const peers=new Set(Array.isArray(d.skiBuddyIDs)?d.skiBuddyIDs.filter(id=>typeof id==='string'&&id):[]);
      for(const peer of peers)buddyIDs.add(peer);
      if(peers.size)buddyDays.add(date);
      totals.skiBuddies=buddyIDs.size;totals.buddyDays=buddyDays.size;totals.groupSize=Math.max(totals.groupSize,peers.size);
      if(!seasons.has(year))seasons.set(year,new Set());seasons.get(year).add(date);
      for(const [id,,,,metric,goal] of defs)if(totals[metric]>=goal&&!unlocked[id])unlocked[id]=time;
      if(seasons.get(year).size>=20&&!unlocked['season-veteran-'+year])unlocked['season-veteran-'+year]=time;
    }
    const socialUnits=new Set(['skiBuddies','buddyDays','groupSize']);
    const cards=defs.map(([id,name,description,icon,metric,goal])=>({id,name,description,icon,unit:({skiHours:'hrs',skiBuddies:'buddies',buddyDays:'days',groupSize:'buddies'})[metric]||metric,goal,value:totals[metric],category:socialUnits.has(metric)?'buddies':'skiing'}));
    const years=new Set([seasonOf(now),...seasons.keys(),...Object.keys(earned).filter(k=>/^season-veteran-\d{4}$/.test(k)).map(k=>Number(k.slice(-4)))]);
    for(const year of [...years].sort((a,b)=>b-a)){
      const id='season-veteran-'+year;
      if(year!==seasonOf(now)&&!unlocked[id]&&!earned[id])continue;
      cards.push({id,name:'Season Veteran · '+seasonLabel(year),description:'Ski on 20 different days this season.',icon:'',unit:'days',goal:20,value:seasons.get(year)?.size||0,category:'skiing'});
    }
    for(const [id,name,description,icon,unit,goal,timeKey] of [
      ['first-challenge','Team Spirit','Complete your first buddy challenge.','','challenges',1,'firstChallengeAt'],
      ['challenge-five','Challenge Accepted','Complete five buddy challenges.','','challenges',5,'fifthChallengeAt'],
      ['first-win','Mountain Victor','Win a category in a completed buddy competition.','','wins',1,'firstWinAt'],
      ['mountain-champion','Mountain Champion','Win categories in ten different completed buddy competitions.','','wins',10,'tenthWinAt']
    ]){
      const value=n(career?.[unit]),time=n(career?.[timeKey])*1000;
      if(value>=goal&&time)unlocked[id]=time;
      cards.push({id,name,description,icon,unit,goal,value,category:'competition'});
    }
    for(const [id,name,description,icon,metric,goal] of [
      ['first-invite','First Invitation','Create your first buddy invitation.','','invitations',1],
      ['invite-accepted','Welcome Aboard','Have a new buddy accept your invitation.','','outgoingAccepted',1],
      ['accepted-invite','Count Me In','Accept an invitation from a new buddy.','','incomingAccepted',1],
      ['five-buddies','Ski Circle','Connect with five different buddies.','','connections',5],
      ['ten-buddies','Ski Community','Connect with ten different buddies.','','connections',10]
    ]){
      const value=n(career?.[metric]),time=n(career?.socialEarned?.[id])*1000;
      if(value>=goal&&time)unlocked[id]=time;
      cards.push({id,name,description,icon,unit:metric==='connections'?'buddies':'invites',goal,value,category:'buddies'});
    }
    return cards.map(c=>{const time=[n(earned[c.id]),unlocked[c.id]].filter(Boolean);const earnedAt=time.length?Math.min(...time):null;return {...c,earnedAt,value:earnedAt?Math.max(c.goal,c.value):c.value}});
  }
  function AchievementMemory({native,days}){
    const stored=native?.earnedAchievements||{},career=native?.buddy?.roster?.plusCareer||{};
    const earned=Object.fromEntries(achievementCollection(days,career,stored).filter(c=>c.earnedAt).map(c=>[c.id,c.earnedAt]));
    const pending=Object.fromEntries(Object.entries(earned).filter(([id,time])=>!stored[id]||time<stored[id]));
    const fingerprint=JSON.stringify(pending);
    React.useEffect(()=>{if(Object.keys(pending).length)window.slopeNative?.('saveAchievements','',{earned:pending})},[fingerprint]);
    return null;
  }
  // Every achievement definition has its own approved illustration.
  // Season Veteran editions share the same design across seasons.
  const achievementArtIDs=[
    'first-tracks','five-runs','runs-25','runs-50',
    'century-club','runs-250','runs-500','ten-miles',
    'miles-25','miles-100','vertical-5000','vertical-10000',
    'everest-club','vertical-50000','vertical-100000','vertical-250000',
    'days-5','season-veteran','resorts-3','mountain-explorer',
    'ski-hour','ski-hours-10','first-invite','invite-accepted',
    'accepted-invite','five-buddies','ten-buddies','first-ski-buddy',
    'ski-buddies-5','ski-buddies-10','buddy-days-5','group-three',
    'first-challenge','challenge-five','first-win','mountain-champion'
  ];
  function achievementArt(card){
    const id=card.id.startsWith('season-veteran-')?'season-veteran':card.id;
    const tile=Math.max(0,achievementArtIDs.indexOf(id));
    const tier=card.goal>1?(card.goal>=1000?(card.goal%1000===0?card.goal/1000+'K':Math.round(card.goal/1000)+'K'):String(card.goal)):'';
    return {tile,tier};
  }
  function AchievementEmblem({card,hero=false}){
    const {tile,tier}=hero?{tile:9,tier:''}:achievementArt(card);
    const localTile=tile%12;
    const artwork=hero?undefined:'url(achievement-badges-'+['a','b','c'][Math.floor(tile/12)]+'.webp)';
    return h('div',{className:'achievement-emblem'+(hero?' achievement-emblem-hero':''),'aria-hidden':true},
      h('span',{className:'achievement-art',style:{backgroundImage:artwork,backgroundPosition:(localTile%4)*100/3+'% '+Math.floor(localTile/4)*50+'%'}}),
      tier&&h('span',{className:'achievement-tier'},tier),
      !hero&&card.earnedAt&&h('span',{className:'achievement-earned-mark'},'✓'));
  }
  function Achievements({native,days,onClose}){
    const [filter,setFilter]=React.useState('all'),[category,setCategory]=React.useState('all');
    const cards=achievementCollection(days,native?.buddy?.roster?.plusCareer||{},native?.earnedAchievements||{});
    const earned=cards.filter(c=>c.earnedAt).length;
    const visible=cards.filter(c=>(category==='all'||c.category===category)&&(filter==='all'||(filter==='earned'?c.earnedAt:!c.earnedAt)));
    return h('section',{className:'plus-screen achievement-screen','data-feature-tier':'plus'},
      h('div',{className:'plus-header'},h('button',{className:'history-back',onClick:onClose},icon('back'),'Runs'),h('h2',null,'Achievements',h(Badge))),
      h('div',{className:'achievement-hero'},h(AchievementEmblem,{hero:true}),h('div',null,h('strong',null,earned+' of '+cards.length+' earned'),h('p',null,'Your collection grows every season. Earned badges stay yours.'))),
      h('div',{className:'plus-tabs',role:'group','aria-label':'Filter achievements'},...['all','earned','progress'].map(key=>h('button',{key,'aria-pressed':filter===key,onClick:()=>setFilter(key)},({all:'All',earned:'Earned',progress:'In progress'})[key]))),
      h('label',{className:'plus-field'},'Category',h('select',{value:category,onChange:e=>setCategory(e.target.value)},...Object.entries({all:'All categories',skiing:'Skiing',buddies:'Buddies',competition:'Competition'}).map(([key,label])=>h('option',{key,value:key},label)))),
      h('div',{className:'achievement-grid'},...visible.map(c=>h('article',{key:c.id,className:'achievement-card'+(c.earnedAt?' earned':'')},
        h(AchievementEmblem,{card:c}),h('h3',null,c.name),h('p',null,c.description),
        h('div',{className:'achievement-progress',role:'progressbar','aria-label':c.name,'aria-valuemin':0,'aria-valuemax':c.goal,'aria-valuenow':Math.min(c.goal,c.value)},h('i',{style:{width:Math.min(100,c.value/c.goal*100)+'%'}})),
        c.earnedAt?h('small',{className:'achievement-earned'},'✓ Earned '+new Date(c.earnedAt).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})):h('small',null,fmt(Math.min(c.goal,c.value),['mi','hrs'].includes(c.unit)?1:0)+' / '+fmt(c.goal)+' '+c.unit)))),
      !visible.length&&h('p',{className:'achievement-empty'},filter==='earned'?'No earned badges in this category yet.':'No in-progress badges in this category.'),
      h('p',{className:'achievement-note'},'Personal milestones count completed, recorded ski sessions. Competition wins count after the group session ends with at least two saved results. Buddy session badges use distinct, freshly shared group locations while recording. New invitation milestones start when this update is deployed. Sample and test-resort sessions do not count toward personal milestones.'));
  }
  function sessionExtras(day){
    const skiing=Number.isFinite(day.skiingSeconds)?Math.min(n(day.skiingSeconds),n(day.sec)):null;
    const recorded=n(day.sec),longest=Math.max(0,...(day.runs||[]).map(r=>n(r.mi)));
    const buddies=Array.isArray(day.skiBuddyIDs)?new Set(day.skiBuddyIDs).size:null;
    const newBuddies=Array.isArray(day.newBuddyIDs)?new Set(day.newBuddyIDs).size:null;
    const wall=day.startedAt!=null&&day.endedAt!=null?(new Date(day.endedAt)-new Date(day.startedAt))/1000:null;
    return {skiing,recorded,other:skiing===null?null:Math.max(0,recorded-skiing),share:skiing===null||!recorded?null:Math.round(100*skiing/recorded),buddies,newBuddies,longest,averageRun:(day.runs||[]).length?n(day.mi)/day.runs.length:0,paused:Number.isFinite(wall)?Math.max(0,wall-recorded):null};
  }
  function SessionMetrics({day}){
    const x=sessionExtras(day),duration=s=>s===null?'—':Math.floor(s/3600)+'h '+Math.floor(s%3600/60)+'m',count=n=>n===null?'—':fmt(n);
    return h('details',{className:'panel session-extra','data-feature-tier':'plus'},
      h('summary',null,'Session breakdown ',h(Badge)),
      h('div',{className:'plus-metric-grid'},metric('Skiing time (est.)',duration(x.skiing)),metric('Other recorded time',duration(x.other)),metric('Recording time',duration(x.recorded)),metric('Skiing share',x.share===null?'—':x.share+'%'),metric('Buddies skied with',count(x.buddies)),metric('New buddies',count(x.newBuddies)),metric('Longest run',fmt(x.longest,2),'mi'),metric('Avg run distance',fmt(x.averageRun,2),'mi'),x.paused!==null&&metric('Time off recording',duration(x.paused))),
      h('p',null,'Skiing time estimates motion on recorded downhill runs; other time includes lifts, stops and GPS gaps. Buddies are distinct group members sharing a fresh location on the same mountain during your recording. A dash means the metric was not captured.'));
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
    return h('section',{className:'plus-screen','data-feature-tier':'plus'},h('div',{className:'plus-header'},h('button',{className:'history-back',onClick:onClose},icon('back'),'Runs'),h('h2',null,'Your ski stats',h(Badge))),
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
    if(expanded)return h('section',{className:'panel plus-replay replay-dock classic-dock','data-feature-tier':'plus','aria-label':'Session replay'},
      h('div',{className:'replay-dock-timeline'},h('span',null,clockText(elapsed)),scrub,h('span',null,clockText(route.total))),
      h('div',{className:'replay-dock-controls'},h('button',{className:'hot','aria-label':playing?'Pause':'Play',onClick:play},icon(playing?'stop':'play')),h('button',{'aria-label':'Restart',onClick:restart},icon('reset')),speed,onCinematic&&h('button',{onClick:onCinematic},'Cinema'),onClose&&h('button',{'aria-label':'Close replay',onClick:onClose},icon('close'))));
    return h('section',{className:'panel plus-replay','data-feature-tier':'plus','aria-label':'Session replay'},h('div',{className:'plus-replay-top'},h('b',{className:'plus-labeled-heading'},example?'Sample replay':'Replay your runs',h(Badge)),h('span',null,clockText(elapsed)+' / '+clockText(route.total)),onClose&&h('button',{className:'cinematic-text',onClick:onClose},'Done')),scrub,h('div',{className:'plus-replay-controls'},h('button',{className:'hot',onClick:play},icon(playing?'stop':'play'),playing?'Pause':'Play'),h('button',{onClick:restart},'Restart'),h('label',null,'Speed ',speed)),h('small',null,example?'Sample route · illustrative timing.':'Downhill recording only; lifts and GPS gaps are skipped.'),onCinematic&&h('button',{onClick:onCinematic},'Return to Cinematic'));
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
  function Replay({initialMode='cinematic',segments,onPosition,onScene,onExport,onClose,example=false,expanded=false,resort='',name='You',runGroups=[],focus=null,onRunSelect,exportStatus=''}){
    const [classic,setClassic]=React.useState(false),[consent,setConsent]=React.useState(''),[more,setMore]=React.useState(false),[highlightRate,setHighlightRate]=React.useState(null);
    const [elapsed,setElapsed]=React.useState(0),[playing,setPlaying]=React.useState(false),[rate,setRate]=React.useState(readReplayRate),[mode,setMode]=React.useState(initialMode),[speedColor,setSpeedColor]=React.useState(true),[friends,setFriends]=React.useState([]),[notice,setNotice]=React.useState('');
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
    if(expanded)return h('section',{className:'panel plus-replay replay-dock','data-feature-tier':'plus','aria-label':'Cinematic replay'},
      more&&h('div',{className:'replay-more-panel panel','aria-label':'Replay options'},h('div',{className:'plus-replay-top'},h('b',null,'Replay options'),classicButton,h('button',{className:'cinematic-text',onClick:()=>setMore(false)},'Done')),metricStrip,runSelector,options,buddyOptions,confirmation,status,disclaimer),
      h('div',{className:'replay-dock-timeline'},h('span',null,clockText(elapsed)),scrub,h('span',null,clockText(route.total))),
      h('div',{className:'replay-dock-controls'},h('button',{className:'hot','aria-label':playing?'Pause':'Play',onClick:play},icon(playing?'stop':'play')),h('button',{'aria-label':'Restart',onClick:restart},icon('reset')),speed,
        h('select',{'aria-label':'Camera mode',value:mode,onChange:e=>setMode(e.target.value)},...Object.entries({cinematic:'Cinema',follow:'Follow',flyover:'Flyover',overhead:'Overhead',buddies:'Buddies'}).map(([value,label])=>h('option',{key:value,value},label))),
        h('button',{'aria-label':'Replay options','aria-expanded':more,onClick:()=>setMore(v=>!v)},'•••'),h('button',{'aria-label':'Close replay',onClick:onClose},icon('close'))),
      !more&&status&&h('span',{className:'replay-dock-status',role:'status'},exportStatus||notice));
    return h('section',{className:'panel plus-replay cinematic-replay','data-feature-tier':'plus','aria-label':'Cinematic replay'},
      h('div',{className:'plus-replay-top'},h('b',{className:'plus-labeled-heading'},example?'Sample replay':'Cinematic replay',h(Badge)),h('div',{className:'replay-header-actions'},classicButton,h('button',{className:'cinematic-text',onClick:onClose},'Done'))),
      metricStrip,modeButtons,runSelector,
      h('div',{className:'plus-replay-top'},h('span',null,clockText(elapsed)),h('span',null,clockText(route.total))),scrub,
      h('div',{className:'plus-replay-controls'},h('button',{className:'hot',onClick:play},icon(playing?'stop':'play'),playing?'Pause':'Play'),h('button',{onClick:restart},'Restart'),speed),
      options,buddyOptions,confirmation,status,disclaimer);
  }
  const competitionMetrics={ft:{label:'Vertical',unit:'ft',goal:15000,step:5000},runs:{label:'Runs',unit:'runs',goal:15,step:5},mi:{label:'Distance',unit:'mi',goal:20,step:5}};
  const scoreText=(row,key)=>fmt(row?.[key],key==='mi'?1:0)+' '+competitionMetrics[key].unit;
  function rankedScores(rows,key){return (rows||[]).filter(r=>r&&typeof r.id==='string'&&Number.isFinite(r[key])&&r[key]>=0).sort((a,b)=>b[key]-a[key]||a.name.localeCompare(b.name)||a.id.localeCompare(b.id)).map((row,i,all)=>({...row,rank:i&&row[key]===all[i-1][key]?all.findIndex(r=>r[key]===row[key])+1:i+1}));}
  function challengeProgress(challenge,rows){
    const entries=new Map((challenge?.entries||[]).map(e=>[e.id,e.team]));
    const ranked=rankedScores(rows,challenge?.metric||'ft').filter(r=>entries.has(r.id));
    const sum=entries=>entries.reduce((n,r)=>n+r[challenge.metric],0);
    if(!challenge)return [];
    if(challenge.kind==='team')return ['A','B'].map(team=>({id:team,name:'Team '+team,value:sum(ranked.filter(r=>entries.get(r.id)===team)),count:ranked.filter(r=>entries.get(r.id)===team).length}));
    if(challenge.kind==='group')return [{id:'group',name:'Group progress',value:sum(ranked),count:ranked.length}];
    return ranked.map(r=>({id:r.id,name:r.name,value:r[challenge.metric],count:1}));
  }
  function groupAwards(rows){
    return [['ft','King of the Mountain'],['runs','Run Machine'],['mi','Marathon Skier']].flatMap(([key,title])=>{const ranked=rankedScores(rows,key);if(ranked.length<2||!ranked[0][key])return [];return [{title,key,names:ranked.filter(r=>r.rank===1).map(r=>r.name),value:ranked[0][key]}]});
  }
  function competitionNotice(previous,next,self){
    if(!previous||!next||previous.room!==next.room)return null;
    const old=new Map(previous.rows.map(r=>[r.id,r])),mine=next.rows.find(r=>r.id===self),oldMine=old.get(self);
    for(const r of next.rows){const p=old.get(r.id);if(!p||r.id===self)continue;
      for(const key of ['ft','runs','mi']){const step=competitionMetrics[key].step;if(Math.floor(r[key]/step)>Math.floor(p[key]/step))return r.name+' reached '+scoreText(r,key)+' in this session.';}
      if(mine&&oldMine&&p.ft<=oldMine.ft&&r.ft>mine.ft)return r.name+' moved ahead of you in vertical.';
    }
    return null;
  }
  function CompetitionNotice({native}){
    const previous=React.useRef(null),[message,setMessage]=React.useState('');
    const roster=native?.buddy?.roster,room=native?.buddy?.selectedGroup;
    React.useEffect(()=>{
      const current=room?{room,rows:roster?.sessionStats||[]}:null;
      let enabled=false;try{enabled=localStorage.getItem('slope.plus.competitionAlerts')==='yes'}catch{}
      if(!enabled)setMessage('');
      const next=enabled?competitionNotice(previous.current,current,roster?.selfID):null;
      previous.current=current;
      if(next&&!native?.buddy?.roster?.safetyAlerts?.length)setMessage(next);
    },[room,roster?.sessionStats]);
    React.useEffect(()=>{if(!message)return;const timer=setTimeout(()=>setMessage(''),4500);return()=>clearTimeout(timer)},[message]);
    return message&&h('div',{className:'competition-toast',role:'status'},icon('bars'),h('span',null,message),h('button',{'aria-label':'Dismiss competition notification',onClick:()=>setMessage('')},icon('close')));
  }
  function RankList({rows,metricKey,selfID,room,roster,onSelect}){
    const list=rankedScores(rows,metricKey),positions=React.useRef(new Map()),nodes=React.useRef(new Map());
    React.useLayoutEffect(()=>{const next=new Map();for(const row of list){const node=nodes.current.get(row.id);if(!node)continue;const y=node.getBoundingClientRect().top,old=positions.current.get(row.id);next.set(row.id,y);if(old!=null&&Math.abs(old-y)>2&&node.animate&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches)node.animate([{transform:'translateY('+(old-y)+'px)'},{transform:'translateY(0)'}],{duration:260,easing:'ease-out'});}positions.current=next;},[list.map(r=>r.id).join('|'),metricKey]);
    const high=list[0]?.[metricKey]||1;
    return list.length?h('ol',{className:'competition-ranking'},...list.map(r=>{
      const person=room?.participants?.find(p=>p.id===r.id)||roster?.members?.find(p=>p.id===r.id);
      return h('li',{key:r.id,ref:node=>{if(node)nodes.current.set(r.id,node);else nodes.current.delete(r.id)}},
        h('button',{className:'competition-row'+(r.id===selfID?' is-you':''),onClick:()=>onSelect?.(r.id),disabled:!onSelect||r.id===selfID},
          h('span',{className:'competition-rank'},r.rank),
          typeof BuddyAvatar==='function'?h(BuddyAvatar,{name:r.name,photo:person?.avatar}):h('span',{className:'competition-initial'},r.name.slice(0,1)),
          h('div',{className:'competition-person'},h('b',null,r.name+(r.id===selfID?' (You)':'')),h('span',{className:'competition-meter'},h('i',{style:{width:Math.min(100,r[metricKey]/high*100)+'%'}}))),
          h('strong',null,scoreText(r,metricKey)),onSelect&&r.id!==selfID&&icon('next')));
    })):h('p',{className:'plus-empty'},'No shared scores yet.');
  }
  function CompetitionAwards({rows,personal,challenge,progress}){
    const awards=groupAwards(rows);
    return h('div',{className:'competition-awards'},...awards.map(a=>h('div',{key:a.key},h('span',{'aria-hidden':true},'🏆'),h('b',null,a.title),h('small',null,a.names.join(' & ')+' · '+scoreText({[a.key]:a.value},a.key)))),
      personal&&h('div',null,h('span',null,'⭐'),h('b',null,'Personal Best'),h('small',null,personal)),
      challenge&&progress.some(p=>p.count&&p.value>=challenge.goal)&&h('div',null,h('span',null,'🤝'),h('b',null,'Challenge complete'),h('small',null,progress.filter(p=>p.count&&p.value>=challenge.goal).map(p=>p.name).join(', '))),
      !awards.length&&!personal&&h('small',null,'Awards appear as recorded scores come in. Ties share the award.'));
  }
  function shareGroupRecap(recap){
    const rows=recap.rows,totals=rows.reduce((a,r)=>({runs:a.runs+r.runs,mi:a.mi+r.mi,ft:a.ft+r.ft}),{runs:0,mi:0,ft:0});
    const awards=groupAwards(rows),text=('SlopeBuddy · '+recap.resort+' group recap\n'+rows.length+' buddies · '+scoreText(totals,'runs')+' · '+scoreText(totals,'mi')+' · '+scoreText(totals,'ft')+' vertical\n'+rows.map(r=>r.name+': '+scoreText(r,'runs')+', '+scoreText(r,'mi')+', '+scoreText(r,'ft')).join('\n')+'\n'+awards.map(a=>a.title+': '+a.names.join(', ')).join('\n')+'\nhttps://slope-buddy.com').slice(0,1800);
    const canvas=document.createElement('canvas');canvas.width=900;canvas.height=1120;
    const ctx=canvas.getContext('2d');let image;
    if(ctx){ctx.fillStyle='#093963';ctx.fillRect(0,0,900,1120);ctx.textAlign='center';
      const print=(text,y,size,color='#ffffff')=>{ctx.fillStyle=color;ctx.font='700 '+size+'px system-ui';ctx.fillText(text,450,y,840)};
      print('SlopeBuddy',100,56,'#ffc18b');print(recap.resort,170,44);print(rows.length+' buddies · Group recap',220,32);
      print(fmt(totals.ft)+' ft vertical',330,70);print(scoreText(totals,'runs')+' · '+scoreText(totals,'mi'),390,38);
      const visible=rankedScores(rows,'ft').slice(0,8);
      visible.forEach((r,i)=>{const y=460+i*65;ctx.fillStyle=i%2?'#164e76':'#205b82';ctx.fillRect(45,y-37,810,55);print(r.name+' · '+scoreText(r,'runs')+' · '+scoreText(r,'ft'),y,30)});
      if(rows.length>8)print('And '+(rows.length-8)+' more buddies',1010,28);print('slope-buddy.com',1080,30,'#d9eefb');image=canvas.toDataURL('image/png');
    }
    window.slopeNative('shareRecap',text,{image});
  }
  function Leaderboard({native,days=[],onMap,onReplay}){
    const buddy=native?.buddy,roster=buddy?.roster,room=roster?.liveSessions?.find(r=>r.id===buddy.selectedGroup&&r.joined);
    const [metricKey,setMetric]=React.useState('ft'),[open,setOpen]=React.useState(false),[tab,setTab]=React.useState('live'),[busy,setBusy]=React.useState(false),[compare,setCompare]=React.useState(null),[kind,setKind]=React.useState('group'),[goalMetric,setGoalMetric]=React.useState('runs'),[goal,setGoal]=React.useState('15'),[confirm,setConfirm]=React.useState(null),[recapRoom,setRecapRoom]=React.useState(null);
    const [alerts,setAlerts]=React.useState(()=>{try{return localStorage.getItem('slope.plus.competitionAlerts')==='yes'}catch{return false}});
    const self=roster?.selfID,own=roster?.statsSharing===true,rows=roster?.sessionStats||[],mine=rows.find(r=>r.id===self),peer=rows.find(r=>r.id===compare),challenge=roster?.plusChallenge,progress=challengeProgress(challenge,rows),entry=challenge?.entries?.find(e=>e.id===self);
    const recaps=roster?.plusRecaps||[],recap=recaps.find(r=>r.room===recapRoom)||recaps[0];
    const targetDay=days.find(d=>!d.example&&d.endedAt&&d.runs?.length&&d.buddySession&&(room?String(d.buddySession).toLowerCase()===room.id.toLowerCase():true));
    const personal=mine&&realDays(days).length?(()=>{const old=summarize(realDays(days));return [['ft',old.bestVertical],['runs',old.bestRuns],['mi',old.bestDistance]].filter(([k,v])=>v>0&&mine[k]>v).map(([k])=>competitionMetrics[k].label).join(' & ')})():null;
    React.useEffect(()=>{setCompare(null);setConfirm(null)},[room?.id]);
    const command=(action,fields={})=>{if(busy)return;setBusy(true);nativeCommand(action,'',fields);setTimeout(()=>setBusy(false),1400)};
    const metricTabs=h('div',{className:'plus-tabs',role:'group','aria-label':'Leaderboard metric'},...Object.entries(competitionMetrics).map(([key,m])=>h('button',{key,'aria-pressed':metricKey===key,onClick:()=>setMetric(key)},m.label)));
    const btn=(label,fn,disabled=false,hot=false)=>h('button',{className:hot?'hot full':'full',disabled:busy||disabled,onClick:fn},label);
    const shareToggle=room&&h('div',{className:'competition-sharing'},h('label',null,h('input',{type:'checkbox',checked:own,disabled:busy||(!own&&!buddy.sharing),onChange:e=>{setBusy(true);nativeCommand('setStatsSharing',e.target.checked?'yes':'no');setTimeout(()=>setBusy(false),1400)}}),' Share my stats'),!buddy.sharing&&h('small',null,'Enable buddy location sharing at the resort to participate.'));
    const options=[['live','Live'],['challenge','Challenges'],['season','Season'],['recap','Recaps']];
    const dayRows=!!targetDay?.runs?.length;
    if(!room&&!roster?.plusRivals?.length&&!recaps.length&&!targetDay&&!roster?.members?.some(m=>m.status==='accepted'))return null;
    const currentTab=!room&&['live','challenge'].includes(tab)?'season':tab;
    return h('section',{className:'panel plus-leaderboard competition','data-feature-tier':'plus'},h('button',{className:'plus-section-button','aria-expanded':open,onClick:()=>setOpen(!open)},h('span',{className:'plus-leaderboard-heading'},icon('bars'),'Buddy leaderboard',h(Badge)),icon(open?'close':'next')),
      open&&h(React.Fragment,null,
        room&&h('div',{className:'competition-heading'},h('div',null,h('b',null,room.name),h('small',null,rows.length+' buddies sharing stats')),h('span',{className:'competition-live'},rows.length?'● Live':'Waiting')),
        h('div',{className:'plus-tabs competition-tabs',role:'group','aria-label':'Buddy competition'},...options.filter(([key])=>room||['season','recap'].includes(key)).map(([key,label])=>h('button',{key,'aria-pressed':currentTab===key,onClick:()=>{setTab(key);setConfirm(null)}},label))),
        currentTab==='live'&&h(React.Fragment,null,shareToggle,metricTabs,h(RankList,{rows,metricKey,selfID:self,room,roster,onSelect:setCompare}),
          compare&&h('div',{className:'competition-compare'},h('div',{className:'plus-replay-top'},h('b',null,'Head to head'),h('button',{onClick:()=>setCompare(null),'aria-label':'Close comparison'},icon('close'))),mine&&peer?h('div',{className:'competition-compare-grid'},h('b',null,'You'),h('b',null,peer.name),...Object.keys(competitionMetrics).flatMap(k=>[metric(competitionMetrics[k].label,scoreText(mine,k)),metric(competitionMetrics[k].label,scoreText(peer,k))])):h('small',null,'Both buddies need to share fresh scores to compare.')),
          h('div',{className:'competition-actions'},onMap&&btn('View buddies on map',onMap),dayRows&&btn('Replay with buddies',()=>onReplay?.(targetDay))),
          h('h3',null,'Today’s awards'),h(CompetitionAwards,{rows,personal,challenge,progress}),
          h('label',{className:'competition-alert-toggle'},h('input',{type:'checkbox',checked:alerts,onChange:e=>{setAlerts(e.target.checked);try{localStorage.setItem('slope.plus.competitionAlerts',e.target.checked?'yes':'no')}catch{}}}),' Milestone & ranking alerts in app'),
          btn('Save shared results',()=>setConfirm('save'),!mine||mine.runs<1),h('small',null,'Save your latest completed-run totals for the group recap and season rankings before leaving.')),
        currentTab==='challenge'&&h(React.Fragment,null,shareToggle,challenge?h('div',{className:'competition-challenge'},h('b',null,({group:'Group challenge',individual:'Individual challenge',team:'Team challenge'})[challenge.kind]),h('strong',null,'Goal: '+scoreText({[challenge.metric]:challenge.goal},challenge.metric)),h('small',null,'Uses today’s fresh shared scores from buddies who join.'),...progress.map(p=>h('div',{key:p.id,className:'competition-progress'},h('div',null,h('b',null,p.name),h('small',null,scoreText({[challenge.metric]:p.value},challenge.metric)+' / '+scoreText({[challenge.metric]:challenge.goal},challenge.metric))),h('span',{className:'competition-meter'},h('i',{style:{width:Math.min(100,p.value/challenge.goal*100)+'%'}})),p.count>0&&p.value>=challenge.goal&&h('small',null,'✓ Goal reached'))),
          !entry&&own&&(challenge.kind==='team'?h('div',{className:'competition-actions'},btn('Join Team A',()=>command('plus-join-challenge',{id:challenge.id,team:'A'})),btn('Join Team B',()=>command('plus-join-challenge',{id:challenge.id,team:'B'}))):btn('Join challenge',()=>command('plus-join-challenge',{id:challenge.id,team:'solo'}),false,true)),
          entry&&btn('Leave challenge',()=>command('plus-join-challenge',{id:challenge.id,team:'leave'})),room.mine&&btn('End challenge',()=>setConfirm('end'))):
          room.mine?h('div',{className:'competition-challenge'},h('h3',null,'Create a challenge'),h('label',null,'Challenge type',h('select',{value:kind,onChange:e=>setKind(e.target.value)},h('option',{value:'group'},'Entire group'),h('option',{value:'individual'},'Each skier'),h('option',{value:'team'},'Two teams'))),h('label',null,'Metric',h('select',{value:goalMetric,onChange:e=>{setGoalMetric(e.target.value);setGoal(String(competitionMetrics[e.target.value].goal))}},...Object.entries(competitionMetrics).map(([k,m])=>h('option',{key:k,value:k},m.label)))),h('label',null,'Goal ('+competitionMetrics[goalMetric].unit+')',h('input',{type:'number',min:1,max:{runs:500,mi:200,ft:250000}[goalMetric],step:goalMetric==='runs'?1:.1,value:goal,onChange:e=>setGoal(e.target.value)})),btn('Start challenge',()=>command('plus-create-challenge',{kind,metric:goalMetric,goal:Number(goal)}),!Number.isFinite(Number(goal))||Number(goal)<1||Number(goal)>{runs:500,mi:200,ft:250000}[goalMetric]||(goalMetric==='runs'&&!Number.isInteger(Number(goal))),true)):h('p',null,'The session host can start a challenge for everyone.')),
        currentTab==='season'&&h(React.Fragment,null,h('h3',null,(roster?.plusSeason?seasonLabel(roster.plusSeason)+' season':'Season')+' · Buddies'),h('small',null,'Only explicitly saved results from you and your current buddies count. Not a complete ski history.'),metricTabs,h(RankList,{rows:roster?.plusRivals,metricKey,selfID:self,roster}),...(roster?.plusResults||[]).map(r=>h('div',{className:'competition-result',key:r.recording},h('div',null,h('b',null,r.resort),h('small',null,new Date(r.time*1000).toLocaleDateString()+' · '+scoreText(r,'runs'))),h('button',{disabled:busy,onClick:()=>setConfirm({delete:r.recording})},'Remove'))),roster?.plusResults?.length>0&&btn('Remove all shared results',()=>setConfirm({delete:'all'}))),
        currentTab==='recap'&&h(React.Fragment,null,dayRows&&btn('Replay with buddies',()=>onReplay?.(targetDay)),recap?h('div',{className:'competition-challenge'},h('label',null,'Saved group session',h('select',{value:recap.room,onChange:e=>setRecapRoom(e.target.value)},...recaps.map(r=>h('option',{key:r.room,value:r.room},r.resort+' · '+new Date(r.time*1000).toLocaleDateString())))),h('small',null,'Includes only buddies who chose to save and share their day.'),h(RankList,{rows:recap.rows,metricKey,selfID:self,roster}),h(CompetitionAwards,{rows:recap.rows}),btn('Share group recap',()=>setConfirm('share'),false,true)):h('p',null,'Save results in a live session to create a group recap.')),
        confirm&&h('div',{className:'cinematic-consent',role:'group','aria-label':'Confirm competition action'},h('b',null,confirm==='save'?'Save and share your totals?':confirm==='share'?'Share this group recap?':confirm==='end'?'End this challenge?':confirm?.delete==='all'?'Remove all your saved results?':'Remove your saved result?'),h('small',null,confirm==='save'?'Your name and aggregate stats will be visible to group members who also save results, and your current buddies in season rankings, for up to 400 days. No GPS route is uploaded. You may remove your result.':confirm==='share'?'The recap includes names and aggregate ski statistics. Share only with the group’s permission.':confirm==='end'?'This removes the current challenge for everyone.':'This removes your contribution from stored group recaps and season totals.'),h('div',{className:'competition-actions'},btn('Cancel',()=>setConfirm(null)),btn('Confirm',()=>{if(confirm==='share')shareGroupRecap(recap);else command(confirm==='save'?'plus-save-result':confirm==='end'?'plus-end-challenge':'plus-delete-result',confirm.delete?{id:confirm.delete}:{});setConfirm(null)},false,true))),
        buddy?.sessionStatus&&h('small',{role:'status'},buddy.sessionStatus)));
  }
  function OfflineMaps({native,onClose}){
    const [query,setQuery]=React.useState(''),[catalog,setCatalog]=React.useState(null),[saved,setSaved]=React.useState([]),[busy,setBusy]=React.useState(''),[message,setMessage]=React.useState('');
    const actual=!!window.slopeNative&&location.protocol==='slopebuddy:';
    async function refresh(){const [manifest,list]=await Promise.all([loadSharedMapManifest(native?.mapLibraryRevision),nativeMapData('offlineList')]);setCatalog(manifest?.maps||[]);setSaved(list?.maps||[])}
    React.useEffect(()=>{if(!actual){setCatalog([]);return}refresh().catch(()=>{setCatalog([]);setMessage('Could not load offline maps. Try again.')})},[native?.mapLibraryRevision]);
    async function change(item,remove){setBusy(item.id);setMessage('');try{const result=await nativeMapData(remove?'offlineRemove':'offlineSave',{id:item.id,revision:item.revision});if(!result?.ok)throw Error('Could not complete');await refresh();setMessage(remove?'Download removed.':'Map ready for offline use.')}catch{setMessage('Could not '+(remove?'remove':'download')+' this map. Please try again.')}finally{setBusy('')}}
    const savedIDs=new Set(saved.map(x=>x.id)),results=(catalog||[]).filter(x=>!savedIDs.has(x.id)&&!['sugar','beech','marshall-hill'].includes(x.appId)&&query.trim()&&(x.area?.[0]||x.id).toLowerCase().includes(query.trim().toLowerCase())).slice(0,35);
    const row=(item,isSaved)=>h('div',{className:'plus-offline-row',key:item.id},h('div',null,h('b',null,item.name||item.area?.[0]||item.id),isSaved&&h('small',null,'Downloaded · '+fmt(item.bytes/1048576,1)+' MB')),h('button',{disabled:!!busy,className:isSaved?'':'hot',onClick:()=>change(item,isSaved)},busy===item.id?'Working…':isSaved?'Remove':'Download'));
    return h('section',{className:'plus-screen','data-feature-tier':'plus'},h('div',{className:'plus-header'},h('button',{className:'history-back',onClick:onClose},icon('back'),'Runs'),h('h2',null,'Offline maps',h(Badge))),h('p',null,'Save an approved 3D resort map before your trip. GPS tracking works without cellular data; live buddy locations need a connection.'),!actual?h('div',{className:'panel'},'Map downloads are available in the native iPhone and iPad app.'):h(React.Fragment,null,h('label',{className:'plus-field'},'Find a resort',h('input',{type:'search',placeholder:'Search resort name',value:query,onChange:e=>setQuery(e.target.value)})),message&&h('p',{role:'status',className:'plus-message'},message),h('h3',null,'Downloaded maps'),h('div',{className:'panel plus-downloads'},saved.length?saved.map(x=>row(x,true)):h('p',null,'No maps downloaded yet.'),h('small',null,'Sugar Mountain and Beech Mountain 3D maps are included with the app.')),query.trim()&&h(React.Fragment,null,h('h3',null,'Available maps'),h('div',{className:'panel plus-downloads'},catalog===null?'Loading…':results.length?results.map(x=>row(x,false)):'No matching approved resorts.'))));
  }
  return {Badge,Achievements,AchievementMemory,achievementCollection,achievementArt,AchievementEmblem,SessionMetrics,sessionExtras,rankedScores,challengeProgress,groupAwards,competitionNotice,CompetitionNotice,readReplayRate,saveReplayRate,replayRateOptions,seasonOf,realDays,summarize,timeline,positionAt,cinematicRoute,sampleAt,sampleAtTime,validateRouteFile,routeFile,Stats,Replay,Leaderboard,OfflineMaps};
})();
if(typeof module!=='undefined')module.exports=PlusExperience;
