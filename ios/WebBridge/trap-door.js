// Packaged only in the internal TestFlight build. No server-side location override.
(function () {
  const H=React.createElement;
  let sequence=0, pendingSearch=null;
  function receiveSearch(request, results) {
    if(pendingSearch?.request===request)pendingSearch.receive(results);
  }
  function ProfileTool({native}) {
    const [open,setOpen]=React.useState(false);
    const [query,setQuery]=React.useState('');
    const [resorts,setResorts]=React.useState(null);
    const [failed,setFailed]=React.useState(false);
    const [retry,setRetry]=React.useState(0);
    const dialog=React.useRef(null);
    React.useEffect(()=>{
      if(open&&!dialog.current?.open)dialog.current?.showModal();
    },[open]);
    React.useEffect(()=>{
      if(!open)return;
      const request=++sequence;
      setResorts(null);setFailed(false);
      const timer=setTimeout(()=>{
        if(pendingSearch?.request===request){pendingSearch=null;setFailed(true)}
      },4000);
      pendingSearch={request,receive(results){
        clearTimeout(timer);pendingSearch=null;
        if(Array.isArray(results))setResorts(results);
        else setFailed(true);
      }};
      try{nativeCommand('trapDoorSearch',query,{request})}
      catch{clearTimeout(timer);pendingSearch=null;setFailed(true)}
      return()=>{
        clearTimeout(timer);
        if(pendingSearch?.request===request)pendingSearch=null;
      };
    },[open,query,retry,native?.mapLibraryRevision]);
    if(!native?.trapDoor)return null;
    const selected=native.trapDoor.resort;
    const close=()=>{setOpen(false);setQuery('');setResorts(null);setFailed(false)};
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
            onChange:e=>setQuery(e.target.value),autoComplete:'off',maxLength:200})),
        failed?H('div',{role:'status'},H('p',null,'Could not load the resorts.'),H('button',{type:'button',onClick:()=>setRetry(v=>v+1)},'Retry')):
          !resorts?H('p',{role:'status'},'Searching resorts…'):
          !resorts.length?H('p',{role:'status'},'No matching resorts.'):
          H('div',{style:{display:'grid',gap:6,maxHeight:'40dvh',overflowY:'auto',marginTop:8}},
            ...resorts.map(r=>H('button',{key:r.index,type:'button',disabled:!native.trapDoor.canSelect,
              style:{textAlign:'left',padding:'12px',display:'block',width:'100%'},
              onClick:()=>{nativeCommand('trapDoorSelect',String(r.index));dialog.current.close()}},
              H('b',null,r.name),H('small',{style:{display:'block',opacity:.75}},r.detail+(r.approved?' · Approved map':'')))))));
  }
  function Banner({native}) {
    if(!native?.trapDoor?.resort)return null;
    return H('div',{role:'status',style:{background:'#fff0d7',color:'#743b00',padding:'calc(8px + env(safe-area-inset-top)) 16px 8px',
      display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,fontSize:13}},
      H('span',null,'Virtual resort · '+native.trapDoor.resort.name),
      H('button',{type:'button',style:{fontSize:12},onClick:()=>nativeCommand('trapDoorExit')},'Exit'));
  }
  window.SlopeInternal={ProfileTool,Banner,receiveSearch,active:native=>Boolean(native?.trapDoor?.resort)};
})();
