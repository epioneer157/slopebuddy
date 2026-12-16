// Packaged only in the internal TestFlight build. No server-side location override.
(function () {
  const H=React.createElement;
  function ProfileTool({native}) {
    const [open,setOpen]=React.useState(false);
    const [query,setQuery]=React.useState('');
    const [resorts,setResorts]=React.useState(null);
    const [failed,setFailed]=React.useState(false);
    const dialog=React.useRef(null);
    React.useEffect(()=>{
      if(!open)return;
      dialog.current?.showModal();
      let alive=true;
      Promise.all([
        fetch('resort-catalog.json').then(r=>{if(!r.ok)throw Error();return r.json()}),
        fetch('shared-map-manifest.json?v='+encodeURIComponent(native.mapLibraryRevision||'')).then(r=>r.ok?r.json():null).catch(()=>null)
      ]).then(([catalog,manifest])=>{
        if(!alive)return;
        const approved=new Map();
        for(const entry of manifest?.maps||[]){
          const list=approved.get(entry.appId)||[];
          list.push(entry);approved.set(entry.appId,list);
        }
        setResorts((catalog.areas||[]).map((area,index)=>{
          const [name,lon,lat,,key]=area;
          const entry=(approved.get(key||name)||[]).find(e=>Math.hypot(e.area[1]-lon,e.area[2]-lat)<0.15);
          const region=entry?.id.match(/^([a-z]{2})-/i)?.[1].toUpperCase();
          return {index,name,detail:region||lat.toFixed(2)+', '+lon.toFixed(2),approved:!!entry};
        }).filter(row=>row.name&&row.name!=='Marshall Hills').sort((a,b)=>Number(b.approved)-Number(a.approved)||a.name.localeCompare(b.name)));
      }).catch(()=>{if(alive)setFailed(true)});
      return()=>{alive=false};
    },[open,native.mapLibraryRevision]);
    if(!native.trapDoor)return null;
    const selected=native.trapDoor.resort;
    const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matches=(resorts||[]).filter(r=>words.every(word=>(r.name+' '+r.detail).toLowerCase().includes(word))).slice(0,40);
    const close=()=>{setOpen(false);setQuery('');setFailed(false)};
    return H(React.Fragment,null,
      H('button',{className:'full',type:'button',style:{marginTop:16},onClick:()=>setOpen(true)},'Trap Door'),
      open&&H('dialog',{className:'buddy-picker',ref:dialog,onClose:close,style:{width:'min(92vw,540px)',maxHeight:'85dvh',overflow:'auto'}},
        H('div',{style:{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12}},
          H('h2',null,'Trap Door'),H('button',{type:'button','aria-label':'Close Trap Door',onClick:()=>dialog.current.close()},'✕')),
        H('p',null,'Choose a resort to virtually enter its ski boundary and test its map.'),
        selected&&H('div',{className:'panel',style:{marginBottom:12}},
          H('b',null,'Virtual location: '+selected.name),
          H('button',{type:'button',className:'full',onClick:()=>{nativeCommand('trapDoorExit');dialog.current.close()}},'Return to real GPS')),
        !native.trapDoor.canSelect&&H('p',{role:'status'},'End your current session and stop buddy sharing before choosing another resort.'),
        H('label',{className:'buddy-native-field'},'Search resorts',
          H('input',{type:'search',autoFocus:true,value:query,placeholder:'Try Big Sky or Yellowstone Club',
            disabled:!native.trapDoor.canSelect,onChange:e=>setQuery(e.target.value),autoComplete:'off'})),
        failed?H('p',{role:'status'},'Could not load the resort list. Close and reopen Trap Door.'):
          !resorts?H('p',{role:'status'},'Loading resorts…'):
          !matches.length?H('p',{role:'status'},'No matching resorts.'):
          H('div',{role:'list',style:{display:'grid',gap:6,maxHeight:'45dvh',overflowY:'auto',marginTop:8}},
            ...matches.map(r=>H('button',{key:r.index,role:'listitem',type:'button',disabled:!native.trapDoor.canSelect,
              style:{textAlign:'left',padding:'12px',display:'block',width:'100%'},
              onClick:()=>{nativeCommand('trapDoorSelect',String(r.index));dialog.current.close()}},
              H('b',null,r.name),H('small',{style:{display:'block',opacity:.75}},r.detail+(r.approved?' · Approved map':'')))))));
  }
  function Banner({native}) {
    if(!native?.trapDoor?.resort)return null;
    return H('div',{role:'status',style:{background:'#fff0d7',color:'#743b00',padding:'8px 16px',
      display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,fontSize:13}},
      H('span',null,'Virtual resort · '+native.trapDoor.resort.name),
      H('button',{type:'button',style:{fontSize:12},onClick:()=>nativeCommand('trapDoorExit')},'Exit'));
  }
  window.SlopeInternal={ProfileTool,Banner,active:native=>Boolean(native?.trapDoor?.resort)};
})();
