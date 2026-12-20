/* global THREE, SugarCanvas, SugarSessionTrack, sugarSessionView, sugarPreviewRun, mapTargetOrigin */
(async function () {
  const map = document.getElementById('map');
  const labelLayer = document.getElementById('labels');
  const loading = document.getElementById('loading');
  const reset = document.getElementById('reset');
  const sample = document.getElementById('sample-view');
  const expand=document.getElementById('expand-map');
  const instructions=document.getElementById('instructions');
  const buddyKey=document.getElementById('buddy-key');
  const slopeList=document.getElementById('slope-list');
  const query=new URLSearchParams(location.search);
  const generated=query.get('resort')==='generated';
  const terrain=generated?await new Promise(resolve=>{
    const receive=event=>{
      if(event.source!==parent||!trustedMapOrigin(event.origin)||event.data?.type!=='terrain-data')return;
      window.removeEventListener('message',receive);
      resolve(event.data);
    };
    window.addEventListener('message',receive);
  }):null;
  const resort=query.get('resort')==='beech'?'beech':'sugar';
  const resortName=generated?terrain.name:resort==='beech'?'Beech Mountain':'Sugar Mountain';
  const allowSample=!sugarSessionView||query.get('sample')==='1';
  document.title=resortName+' 3D Map · SlopeBuddy';
  document.querySelector('h1').textContent=resortName;
  document.getElementById('slope-list-title').textContent=resortName+' Slopes & Lifts';
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const degrees = Math.PI / 180;
  let renderer,data,texture;
  try {
    if(generated){
      data={...terrain.model,trees:terrain.model.trees||[],features:terrain.model.features||[],buildings:terrain.model.buildings||[]};
      document.getElementById('slope-names').hidden=!data.features.length;
      const snow=document.createElement('canvas');
      snow.width=snow.height=data.size[0];
      const ctx=snow.getContext('2d'), image=ctx.createImageData(snow.width,snow.height);
      const bytes=atob(data.heights), n=snow.width;
      const step=(data.extent[1]-data.extent[0])/(n-1);
      const h=i=>(bytes.charCodeAt(i*2)+256*bytes.charCodeAt(i*2+1))/4-data.base;
      const cover=new Uint8Array(n*n),[w,e,northEdge,southEdge]=data.extent;
      for(const [x,z] of data.trees){const col=Math.round((x-w)/(e-w)*(n-1)),row=Math.round((z-northEdge)/(southEdge-northEdge)*(n-1));for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++){const cx=col+a,cy=row+b;if(cx>=0&&cx<n&&cy>=0&&cy<n)cover[cy*n+cx]=Math.min(5,cover[cy*n+cx]+1);}}

      for(let i=0;i<n*n;i++){
        const col=i%n;
        const x=(h(col===0?i:i-1)-h(col===n-1?i:i+1))/step;
        const z=(h(i<n?i:i-n)-h(i>=n*(n-1)?i:i+n))/step;
        const light=(.72-.54*x-.44*z)/Math.hypot(1,x,z);
        const value=clamp(.34+.65*light,0,1);
        const forest=Math.min(.65,cover[i]*.14);
        const snowColor=[55+200*value,120+135*value,167+88*value];
        const ground=[45+119*value,82+135*value,59+105*value];
        image.data.set([...snowColor.map((c,k)=>c*(1-forest)+ground[k]*forest),255],i*4);
      }
      ctx.putImageData(image,0,0);
      // Paint snow-covered trail corridors in the same geographic texture as the app map.
      const terrainTexture=document.createElement('canvas');terrainTexture.width=terrainTexture.height=1024;
      const tex=terrainTexture.getContext('2d');tex.drawImage(snow,0,0,1024,1024);
      const [west,east,north,south]=data.extent;
      tex.lineJoin='round';tex.lineCap='round';
      // Union all ski corridors before painting their snow.
      // A single path per pass prevents a later trail border crossing an earlier trail.
      // Retain only the prior Hatley QA comparison link; all generated maps use blended snow by default.
      const mergedSnow=true;
      if(mergedSnow){
        tex.beginPath();
        for(const [,category,line] of data.features){
          if(category==='lift'||line.length<2)continue;
          for(const [i,[x,z]] of line.entries()){
            const u=(x-west)/(east-west)*1024,v=(z-north)/(south-north)*1024;
            i?tex.lineTo(u,v):tex.moveTo(u,v);
          }
        }
        // Feathered snowbank shading, not a line outlining each individual run.
        // Keep original corridor center and width, and blend every crossing.
        for(const [metres,color,minPixels] of [[52,'#7e9bad26',2],[44,'#b0c6d359',1.7],[37,'#e1f0f8b3',1.5],[32,'#f5fbff',1.3]]){
          tex.strokeStyle=color;tex.lineWidth=Math.max(minPixels,metres*1024/(east-west));tex.stroke();
        }
      }else{
      for(const [,category,line] of data.features){
        if(category==='lift'||line.length<2)continue;
        tex.beginPath();for(const [i,[x,z]] of line.entries()){const u=(x-west)/(east-west)*1024,v=(z-north)/(south-north)*1024;i?tex.lineTo(u,v):tex.moveTo(u,v);}
        tex.strokeStyle='#6387a888';tex.lineWidth=Math.max(2,52*1024/(east-west));tex.stroke();
        tex.strokeStyle='#f5fbff';tex.lineWidth=Math.max(1.3,32*1024/(east-west));tex.stroke();
      }
      }
      texture=new THREE.CanvasTexture(terrainTexture);
    }else{
    const source=document.createElement('script');
    source.src=resort+'-panorama.js?v=9';
    const ready=new Promise((resolve,reject)=>{
      source.onload=resolve;
      source.onerror=()=>reject(new Error('Map data unavailable'));
    });
    document.head.append(source);
    await ready;
    data=window.slopeTerrainData;
    const loader=new THREE.TextureLoader();
    if(location.protocol==='slopebuddy:')loader.setCrossOrigin(undefined);
    texture=await loader.loadAsync(resort+'-snow.webp?v=9');
    }
  } catch (error) {
    loading.textContent = 'The 3D map couldn’t load. Try reopening this page in Safari or Chrome.';
    if(generated)parent.postMessage({type:"slope-map-failed"},mapTargetOrigin);
    console.error(error);
    return;
  }

  const [minX, maxX, minZ, maxZ] = data.extent;
  const [columns, rows] = data.size;
  const width = maxX - minX, depth = maxZ - minZ;
  const packed = atob(data.heights);
  const heights = new Float32Array(columns * rows);
  const elevationBase=generated?data.base:resort==='beech'?1350:1180;
  for (let i = 0; i < heights.length; i++) {
    heights[i] = ((packed.charCodeAt(i * 2) + packed.charCodeAt(i * 2 + 1) * 256) / 4 - elevationBase) * 1.82;
  }
  const height = (x, z) => {
    const col = clamp((x - minX) / width * (columns - 1), 0, columns - 1);
    const row = clamp((z - minZ) / depth * (rows - 1), 0, rows - 1);
    const i = Math.min(columns - 2, Math.floor(col));
    const j = Math.min(rows - 2, Math.floor(row));
    const dx = col - i, dz = row - j;
    const index = j * columns + i;
    const a = heights[index], b = heights[index + 1], c = heights[index + columns], d = heights[index + columns + 1];
    return dx + dz < 1 ? a * (1 - dx - dz) + b * dx + c * dz :
      d * (dx + dz - 1) + b * (1 - dz) + c * (1 - dx);
  };

  const probe = document.createElement('canvas');
  const attributes = {alpha: true, antialias: true};
  const gl = probe.getContext('webgl2', attributes) || probe.getContext('webgl', attributes);
  if (gl) {
    try { renderer = new THREE.WebGLRenderer({canvas: probe, context: gl, ...attributes}); }
    catch (error) { console.warn('Using Canvas for the terrain view', error); }
  }
  const canvas = renderer?.domElement || document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  map.prepend(canvas);
  if (renderer) {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.setClearColor(0x000000, 0);
  }
  const scene = new THREE.Scene();
  if(!generated)scene.fog = new THREE.Fog('#dceef8', 5100, 7850);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 10, generated?width*6+20000:10500);
  texture.encoding = THREE.sRGBEncoding;
  if (renderer) texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());

  const surface = new THREE.PlaneGeometry(width, depth, columns - 1, rows - 1);
  surface.rotateX(-Math.PI / 2);
  surface.translate((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  for (let i = 0; i < heights.length; i++) surface.attributes.position.setY(i, heights[i]);
  scene.add(new THREE.Mesh(surface, new THREE.MeshBasicMaterial({map: texture})));

  // Layered winter tree shapes. An instance buffer keeps the illustrated forest fast on phones.
  function grove(specimen, palette) {
    const body = [], colors = [];
    const levels = specimen ? [
      [.12, .24, .06], [.31, .47, .13], [.49, .67, .16], [.65, .83, .12], [.81, 1.0, .07],
    ] : [[.13, .62, .25], [.37, .81, .20], [.63, 1.02, .13]];
    const sides = 5;
    for (const [bottom, peak, radius] of levels) {
      for (let i = 0; i < sides; i++) {
        const a = i / sides * Math.PI * 2, b = (i + 1) / sides * Math.PI * 2;
        const v = [Math.cos(a) * radius, bottom, Math.sin(a) * radius];
        const w = [Math.cos(b) * radius, bottom, Math.sin(b) * radius];
        const top = [0, peak, 0];
        const t = 0.44 + .56 * Math.max(0, Math.cos(a + 1.45));
        const snow = new THREE.Color(palette[2]).convertSRGBToLinear().lerp(new THREE.Color(palette[1]).convertSRGBToLinear(), t * .53);
        const shade = new THREE.Color(palette[0]).convertSRGBToLinear().lerp(new THREE.Color(palette[1]).convertSRGBToLinear(), t);
        const av = v.map((value, axis) => (value + top[axis]) * .5);
        const aw = w.map((value, axis) => (value + top[axis]) * .5);
        body.push(...v, ...w, ...av, ...w, ...aw, ...av, ...av, ...aw, ...top);
        for (const color of [shade, shade, shade, shade, shade, shade, snow, snow, snow]) {
          colors.push(color.r, color.g, color.b);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(body, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    return geometry;
  }
  const treeColors = [
    ['#276347', '#72a55c', '#e6f3fb'], ['#36734b', '#87af6c', '#d7edf6'],
    ['#2e5d61', '#629794', '#c4e1f3'], ['#306735', '#8fba64', '#e0efe5'],
    ['#47794b', '#9dbf77', '#e4f0e8'], ['#5a8344', '#afc781', '#edf0dc'],
    ['#3b6671', '#82abab', '#d9ecfa'], ['#4f804c', '#a7c182', '#e4efdb'],
  ];
  if (renderer) {
    const treeMaterial = new THREE.MeshBasicMaterial({vertexColors: true, side: THREE.DoubleSide});
    const model = new THREE.Object3D();
    treeColors.forEach((palette, category) => {
      const trees = data.trees.filter(tree => tree[3] === category);
      const forest = new THREE.InstancedMesh(grove(category > 3, palette), treeMaterial, trees.length);
      trees.forEach(([x, z, size], index) => {
        model.position.set(x, height(x, z) - 1, z);
        model.rotation.y = index * 2.4;
        model.scale.set(size * 2.31, size * 1.96, size * 2.31);
        model.updateMatrix();
        forest.setMatrixAt(index, model.matrix);
      });
      scene.add(forest);
    });

  }

  // Separate neighboring labels along their trails before any screen-space layout.
  const markerFractions = {
    'Upper Flying Mile':.50,'Lower Flying Mile':.55,'Easy Street':.65,
    'Gunther’s Way':.52,'Oma’s Meadow':.45,'Northridge':.44,
    'Boulder Dash':.33,'Tom Terrific':.7,'Whoopdedoo':.38,'Switchback':.73,
    'Sugar Slalom':.64,'Crossover':.36,'Big Birch':.67,'Sugar Bear':.61,
    'Little Nell':.65,'Easy Street Extension':.44,'Tiny Tim/Connection':.53,
    'Magic Carpet Area':.57,'Ski School Yard':.47,
  };
  const labelPoints = new Map();
  const lengths=new Map();
  // Use the same cached geographic lift paths as Map Studio; never infer missing lifts.
  const cachedLiftFeatures=window.slopeLiftFeatures?.(resortName,data.geography,generated?null:resort)||[];
  const priorLiftFeatures=generated?[]:window.slopeLiftData?.[resort]||[];
  // Curated names/coordinates take precedence on the two hand-built maps.
  // On other maps, give unnamed mapped lifts a stable descriptive list entry.
  let unnamedLift=0;
  const sharedLifts=data.features.filter(([,category])=>category==='lift');
  const liftFeatures=(sharedLifts.length?[]:priorLiftFeatures.length?priorLiftFeatures:cachedLiftFeatures)
    .filter(([,category,line])=>category==='lift'&&line?.length>1)
    .map(([name,category,line])=>[name||'Unnamed lift '+(++unnamedLift),category,line]);
  const features=[...data.features,...liftFeatures];
  for (const [name, category, original] of features) {
    if (!name||!original?.length) continue;
    const id=category==='lift'?'lift:'+name:name;
    let length = 0;
    const line = [original[0]];
    for (let i = 1; i < original.length; i++) {
      const [a, b] = [original[i - 1], original[i]];
      const distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
      length += distance;
      const steps = Math.max(1, Math.ceil(distance / 5));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        line.push([a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t]);
      }
    }
    lengths.set(id,(lengths.get(id)||0)+length);
    if ((labelPoints.get(id)?.length ?? -1) < length) {
      const index=Math.round((line.length-1)*(markerFractions[name]??.5));
      labelPoints.set(id,{id,name,category,length,point:line[index],
        direction:line[Math.min(line.length-1,index+5)]});
    }
  }
  // Actual mapped building footprints give the base area a sense of scale.
  const mats = ['#47647b', '#e1edf2'].map(color =>
    new THREE.MeshBasicMaterial({color, side: THREE.DoubleSide}));
  for (const footprint of data.buildings) {
    const shape = new THREE.Shape();
    footprint.forEach(([x, z], index) => index ? shape.lineTo(x, -z) : shape.moveTo(x, -z));
    const x = footprint.reduce((sum, point) => sum + point[0], 0) / footprint.length;
    const z = footprint.reduce((sum, point) => sum + point[1], 0) / footprint.length;
    const wall = Math.min(...footprint.map(([x, z]) => height(x, z)));
    const roof = height(x, z) + 9;
    const geometry = new THREE.ExtrudeGeometry(shape, {depth: roof - wall, bevelEnabled: false});
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, wall, 0);
    scene.add(new THREE.Mesh(geometry, [mats[1], mats[0]]));
  }

  const ranked=[...labelPoints.keys()].sort((a,b)=>lengths.get(b)-lengths.get(a));
  const storedKey='slopebuddy-map-labels-'+(generated?resortName:resort);
  let selection;
  try { selection=JSON.parse(localStorage.getItem(storedKey)); } catch {}
  // Preserve existing slope selection and keep lifts opt-in to avoid cluttering the map.
  const selected=new Set(Array.isArray(selection)?selection:ranked.filter(id=>labelPoints.get(id).category!=='lift').slice(0,7));
  const slopeChoices=document.getElementById('slope-choices');
  const liftChoices=document.getElementById('lift-choices');
  for(const id of [...ranked].sort((a,b)=>labelPoints.get(a).name.localeCompare(labelPoints.get(b).name))){
    const {name,category}=labelPoints.get(id);
    const list=category==='lift'?liftChoices:slopeChoices;
    const item=document.createElement('li'),row=document.createElement('label');
    const marker=document.createElement('i'),checkbox=document.createElement('input');
    marker.className='trail-marker';
    marker.dataset.category=category;
    marker.setAttribute('aria-hidden','true');
    checkbox.type='checkbox';
    checkbox.checked=selected.has(id);
    checkbox.addEventListener('change',()=>{
      if(checkbox.checked)selected.add(id);
      else selected.delete(id);
      try { localStorage.setItem(storedKey,JSON.stringify([...selected])); } catch {}
      refreshLiftVisibility();
      queueDraw();
    });
    row.append(marker,name,checkbox);
    item.append(row);
    list.append(item);
  }
  document.getElementById('lift-choices-section').hidden=!liftChoices.children.length;
  document.getElementById('slope-choices-title').hidden=!slopeChoices.children.length;
  if(liftFeatures.length)document.getElementById('slope-names').hidden=false;
  document.getElementById('slope-names').addEventListener('click',()=>slopeList.showModal());
  const labels=ranked.map(id=>{
    const label=labelPoints.get(id);
    const anchor=document.createElement('span');
    anchor.className='map-anchor';
    anchor.dataset.category=label.category;
    const marker=document.createElement('i');
    marker.className='trail-marker';
    const text=document.createElement('span');
    text.className='map-label';
    text.textContent=label.name;
    anchor.append(marker,text);
    labelLayer.append(anchor);
    return {...label,anchor,text};
  });

  const origin = generated?new THREE.Vector3():new THREE.Vector3(15, 244, 10);
  const target = origin.clone();
  const pointer = new THREE.Vector3();
  const viewDirection = new THREE.Vector3();
  const software = renderer ? null : new SugarCanvas(canvas, texture.image, data, height, treeColors);
  let yaw = 0, pitch = 34, zoom = 1, nextFrame = 0, lastSize = [0, 0], showingSample = false;
  let interactive=false;
  const pointers=new Map();
  // Each checked lift owns its line and label; there is no separate global toggle.
  const liftCanvas=document.createElement('canvas');
  liftCanvas.className='app-lift-lines';
  liftCanvas.setAttribute('aria-hidden','true');
  map.append(liftCanvas);
  function refreshLiftVisibility(){
    liftCanvas.hidden=!liftFeatures.some(([name])=>selected.has('lift:'+name));
    document.getElementById('lift-key').hidden=liftCanvas.hidden;
  }
  refreshLiftVisibility();
  const baseYaw=generated?0:resort==='beech'?159:121;
  const sampleSegments=generated?[]:resort==='beech'?data.sample:sugarPreviewRun.segments;
  let fittedInitial=false, fittedTrack=false, animation=0, lastPulse=0;
  let replayPosition=null;
  const replayDot=document.createElement('div');
  replayDot.setAttribute('aria-hidden','true');
  Object.assign(replayDot.style,{position:'absolute',zIndex:'5',width:'18px',height:'18px',border:'3px solid white',background:'#ff6805',borderRadius:'50%',boxShadow:'0 0 0 3px #183c60,0 2px 8px #173f65',transform:'translate(-50%,-50%)',pointerEvents:'none',display:'none'});
  map.append(replayDot);
  window.addEventListener('message',event=>{
    if(event.source!==parent||!trustedMapOrigin(event.origin)||event.data?.type!=='slope-replay-position'||!sugarSessionView)return;
    const p=event.data.position;replayPosition=Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)?p:null;queueDraw();
  });
  const track=new SugarSessionTrack(map,data,height,sampleSegments,queueDraw,setInteractive);
  const samplePoints=sampleSegments.flat().map(({longitude,latitude})=>track.point([longitude,latitude]));
  const buddyButton=document.getElementById('map-buddies');
  const buddiesControl=sugarSessionView&&query.get('buddies')==='1';
  buddyButton.hidden=!buddiesControl;
  buddyButton.disabled=!buddiesControl;
  const syncBuddyButton=()=>buddyButton.setAttribute('aria-pressed',String(track.showBuddies));
  syncBuddyButton();
  window.addEventListener('slope-map-update',syncBuddyButton);
  buddyButton.addEventListener('click',()=>{
    if(!buddiesControl)return;
    track.showBuddies=!track.showBuddies;
    syncBuddyButton();
    window.parent.postMessage({type:'slope-map-buddies',enabled:track.showBuddies},mapTargetOrigin);
    queueDraw();
  });
  function setInteractive(enabled){
    interactive=enabled===true;
    if(!interactive)pointers.clear();
    map.dataset.interactive=String(interactive);
    map.tabIndex=interactive?0:-1;
    instructions.textContent=interactive?'Drag to rotate and tilt. Pinch to zoom.':'Open full screen to move the map.';
  }
  function toggleStandalone(state){
    document.documentElement.classList.toggle('standalone-expanded',state);
    expand.setAttribute('aria-expanded',String(state));
    expand.setAttribute('aria-label',state?'Close full-screen map':'Expand map');
    expand.querySelector('path').setAttribute('d',state?'M6 6l12 12M18 6 6 18':'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5');
    setInteractive(state);
  }
  expand.hidden=sugarSessionView;
  expand.addEventListener('click',()=>toggleStandalone(!interactive));
  window.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||!interactive||slopeList.open)return;
    if(sugarSessionView)window.parent.postMessage({type:'slope-map-close'},mapTargetOrigin);
    else toggleStandalone(false);
  });
  setInteractive(interactive);
  const viewHeight = aspect => generated?Math.max(width*.82,width*1.04/aspect):Math.max(1780, 1440 / aspect);
  function overlapped(a, b) {
    return a.x - 4 < b.x + b.w && a.x + a.w + 4 > b.x &&
      a.y - 6 < b.y + b.h && a.y + a.h + 6 > b.y;
  }
  function updateLabels(w,h) {
    const taken=[{x:8,y:8,w:198,h:36}];
    for(const pin of track.pins()){
      pointer.set(...pin.point).project(camera);
      const px=(pointer.x+1)*w/2,py=(1-pointer.y)*h/2;
      taken.push({x:px-10,y:py-9,w:pin.name?55:20,h:18});
    }
    const displayHeight=(x,z)=>software?software.surfaceHeight(x,z):height(x,z);
    const visible=[];
    camera.getWorldDirection(viewDirection);
    for(const label of labels){
      if(!selected.has(label.id)){label.anchor.hidden=true;continue;}
      const [x,z]=label.point;
      const y=displayHeight(x,z);
      const obstructed=[35,85,150,260,450].some(d=>
        height(x-d*viewDirection.x,z-d*viewDirection.z)>y+8-d*viewDirection.y);
      pointer.set(x,y,z).project(camera);
      const px=(pointer.x+1)*w/2,py=(1-pointer.y)*h/2;
      label.anchor.hidden=obstructed||px<7||px>w-7||py<7||py>h-7;
      if(label.anchor.hidden)continue;
      label.anchor.style.transform='translate('+px+'px,'+py+'px)';
      const [nextX,nextZ]=label.direction;
      pointer.set(nextX,displayHeight(nextX,nextZ),nextZ).project(camera);
      const vx=(pointer.x+1)*w/2-px,vy=(1-pointer.y)*h/2-py;
      let angle=Math.atan2(vy,vx);
      if(angle>Math.PI/2)angle-=Math.PI;
      if(angle<-Math.PI/2)angle+=Math.PI;
      visible.push({label,px,py,angle:clamp(angle,-.78,.78)});
      taken.push({x:px-7,y:py-7,w:14,h:14});
    }
    // Place selected lift names before other labels so their names have priority.
    visible.sort((a,b)=>Number(b.label.category==='lift')-Number(a.label.category==='lift'));
    for(const {label,px,py,angle} of visible){
      const text=label.text;
      text.hidden=false;
      const width=text.offsetWidth,height=text.offsetHeight;
      let placed=false;
      for(const heading of [angle,0]){
        const c=Math.cos(heading),s=Math.sin(heading);
        const dx=Math.abs(c)*width/2+Math.abs(s)*height/2;
        const dy=Math.abs(s)*width/2+Math.abs(c)*height/2;
        const offset=12+width/2;
        const preferred=px<w/2?1:-1;
        for(const side of [preferred,-preferred]){
          const centerX=px+side*c*offset,centerY=py+side*s*offset;
          const box={x:centerX-dx,y:centerY-dy,w:dx*2,h:dy*2};
          if(box.x<2||box.y<2||box.x+box.w>w-2||box.y+box.h>h-2||
            taken.some(other=>overlapped(box,other)))continue;
          taken.push(box);
          text.style.transform='translate('+(centerX-px-width/2)+'px,'+(centerY-py-height/2)+
            'px) rotate('+heading+'rad)';
          placed=true;
          break;
        }
        if(placed)break;
      }
      text.hidden=!placed;
    }
  }
  function drawLiftLines(w,h){
    if(liftCanvas.hidden)return;
    const dpr=Math.min(devicePixelRatio,1.5),pw=Math.round(w*dpr),ph=Math.round(h*dpr);
    if(liftCanvas.width!==pw)liftCanvas.width=pw;
    if(liftCanvas.height!==ph)liftCanvas.height=ph;
    const ctx=liftCanvas.getContext('2d');
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,w,h);
    const surface=(x,z)=>software?software.surfaceHeight(x,z):height(x,z);
    ctx.lineCap='round';ctx.lineJoin='round';
    for(const [name,,line] of liftFeatures){
      if(!selected.has('lift:'+name))continue;
      ctx.beginPath();let active=false;
      for(let i=1;i<line.length;i++){
        const [ax,az]=line[i-1],[bx,bz]=line[i],steps=Math.max(1,Math.ceil(Math.hypot(bx-ax,bz-az)/20));
        for(let j=0;j<=steps;j++){
          const t=j/steps,x=ax+(bx-ax)*t,z=az+(bz-az)*t;
          if(x<minX||x>maxX||z<minZ||z>maxZ){active=false;continue}
          pointer.set(x,surface(x,z)+8,z).project(camera);
          const px=(pointer.x+1)*w/2,py=(1-pointer.y)*h/2;
          active?ctx.lineTo(px,py):ctx.moveTo(px,py);active=true;
        }
      }
      ctx.setLineDash([6,4]);ctx.lineWidth=3.6;ctx.strokeStyle='#f7fbff';ctx.stroke();
      ctx.lineWidth=2;ctx.strokeStyle='#000';ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  function draw() {
    nextFrame = 0;
    const w = map.clientWidth, h = map.clientHeight;
    if (!w || !h) return;
    if (w !== lastSize[0] || h !== lastSize[1]) {
      if (renderer) renderer.setSize(w, h, false);
      else software.resize(w, h);
      lastSize = [w, h];
    }
    const aspect = w / h;
    const vertical = viewHeight(aspect) / zoom;
    const halfX = vertical * aspect / 2;
    camera.left = -halfX; camera.right = halfX;
    camera.top = vertical * .50; camera.bottom = -vertical * .50;
    camera.updateProjectionMatrix();
    const azimuth = (baseYaw + yaw) * degrees, elevation = pitch * degrees;
    const distance = generated?width*2+5300:5300, horizontal = distance * Math.cos(elevation);
    camera.position.set(target.x + horizontal * Math.sin(azimuth), target.y + distance * Math.sin(elevation),
      target.z + horizontal * Math.cos(azimuth));
    camera.lookAt(target);
    camera.updateMatrixWorld();
    if(!fittedInitial){
      fittedInitial=true;
      if(track.pointCount>1)fittedTrack=true;
      if(fit(track.pointCount>1?track.segments.flat():samplePoints))return;
    }
    if(!fittedTrack&&track.pointCount>1&&!interactive){
      fittedTrack=true;
      if(fit(track.segments.flat()))return;
    }
    if (renderer) renderer.render(scene, camera);
    else software.draw(camera);
    drawLiftLines(w,h);
    track.draw(camera,w,h);
    const point=replayPosition&&track.point(replayPosition);
    if(point&&point.every(Number.isFinite)){
      const marker=new THREE.Vector3(...point).project(camera);
      const visible=Math.abs(marker.x)<=1&&Math.abs(marker.y)<=1&&Math.abs(marker.z)<=1;
      replayDot.style.display=visible?'block':'none';
      replayDot.style.left=((marker.x+1)*w/2)+'px';replayDot.style.top=((1-marker.y)*h/2)+'px';
    }else replayDot.style.display='none';
    if(!animation&&track.pins().length)animation=requestAnimationFrame(pulse);
    buddyKey.hidden=!track.example;
    updateLabels(w, h);
  }
  function pulse(now) {
    animation=0;
    if(document.hidden||!track.pins(now).length)return;
    if(now-lastPulse>40){
      track.draw(camera,lastSize[0],lastSize[1],now);
      lastPulse=now;
    }
    animation=requestAnimationFrame(pulse);
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){showLiftLines=readLiftPreference();refreshLiftVisibility();queueDraw()}});
  function queueDraw() {
    if (!nextFrame) nextFrame = requestAnimationFrame(draw);
  }
  function setView(angle, incline) {
    yaw = ((angle + 180) % 360 + 360) % 360 - 180;
    pitch = clamp(incline, 22, 80);
    queueDraw();
  }
  function shiftTarget(dx,dy,worldPerPixel) {
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,1);
    target.addScaledVector(right,dx*worldPerPixel).addScaledVector(up,-dy*worldPerPixel);
  }
  function zoomTo(next,x=map.clientWidth/2,y=map.clientHeight/2) {
    next=clamp(next,1,4.5);
    if(next===zoom)return;
    const w=map.clientWidth,h=map.clientHeight;
    shiftTarget(x-w/2,y-h/2,viewHeight(w/h)/h*(1/zoom-1/next));
    zoom=next;
    queueDraw();
  }
  function fit(points) {
    const bounds=new THREE.Box3();
    const w=map.clientWidth,h=map.clientHeight;
    const right=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0);
    const up=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,1);
    const projected=new THREE.Box2();
    for(const point of points){
      if(!point)continue;
      const position=new THREE.Vector3(...point);
      bounds.expandByPoint(position);
      projected.expandByPoint(new THREE.Vector2(position.dot(right),position.dot(up)));
    }
    if(bounds.isEmpty())return false;
    const center=projected.getCenter(new THREE.Vector2());
    const extent=projected.getSize(new THREE.Vector2());
    target.copy(bounds.getCenter(new THREE.Vector3()));
    target.addScaledVector(right,center.x-target.dot(right));
    target.addScaledVector(up,center.y-target.dot(up));
    const widthFit=viewHeight(w/h)*w/h/Math.max(extent.x*1.24,100);
    const heightFit=viewHeight(w/h)/Math.max(extent.y*1.24,100);
    zoomTo(Math.min(widthFit,heightFit,2.6));
    queueDraw();
    return true;
  }
  function resetView() {
    pointers.clear();
    fittedInitial=false;
    target.copy(origin);
    zoomTo(1);
    setView(0,34);
  }
  reset.addEventListener('click',resetView);
  sample.hidden=!allowSample;
  sample.addEventListener('click',()=>{
    showingSample=!showingSample;
    sample.textContent=showingSample?'Hide Sample Run':'Show Sample Run';
    sample.setAttribute('aria-pressed',showingSample?'true':'false');
    track.sample(showingSample?sampleSegments:[]);
    queueDraw();
  });

  function anchor(event) {
    const rect=map.getBoundingClientRect();
    return {x:event.clientX-rect.left,y:event.clientY-rect.top};
  }
  function pair() {
    const [a,b]=pointers.values();
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,distance:Math.hypot(a.x-b.x,a.y-b.y)};
  }
  const overButton=event=>event.target.closest('button')!==null;
  map.addEventListener('pointerdown',event=>{
    if(!interactive||overButton(event)||event.button!==0||pointers.size>=2)return;
    pointers.set(event.pointerId,anchor(event));
    map.setPointerCapture(event.pointerId);
  });
  map.addEventListener('pointermove',event=>{
    const previous=pointers.get(event.pointerId);
    if(!interactive||!previous)return;
    const next=anchor(event);
    if(pointers.size===2){
      const before=pair();
      pointers.set(event.pointerId,next);
      const after=pair();
      if(before.distance>4)zoomTo(zoom*after.distance/before.distance,before.x,before.y);
      shiftTarget(before.x-after.x,before.y-after.y,viewHeight(map.clientWidth/map.clientHeight)/map.clientHeight/zoom);
      queueDraw();
    }else{
      pointers.set(event.pointerId,next);
      if(event.shiftKey){
        shiftTarget(previous.x-next.x,previous.y-next.y,viewHeight(map.clientWidth/map.clientHeight)/map.clientHeight/zoom);
        queueDraw();
      }else setView(yaw-(next.x-previous.x)*.48,pitch+(next.y-previous.y)*.28);
    }
  });
  const release=event=>pointers.delete(event.pointerId);
  map.addEventListener('lostpointercapture',release);
  map.addEventListener('pointercancel',release);
  map.addEventListener('pointerup',release);
  map.addEventListener('wheel',event=>{
    if(!interactive||(!event.ctrlKey&&document.activeElement!==map))return;
    event.preventDefault();
    const {x,y}=anchor(event);
    zoomTo(zoom*Math.exp(-event.deltaY*.002),x,y);
  },{passive:false});
  map.addEventListener('keydown',event=>{
    if(!interactive||event.target!==map)return;
    if(['+','=','-'].includes(event.key)){
      event.preventDefault();
      zoomTo(zoom*(event.key==='-'?1/1.37:1.37));
      return;
    }
    const delta={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,5],ArrowDown:[0,-5]}[event.key];
    if(!delta)return;
    event.preventDefault();
    setView(yaw+delta[0],pitch+delta[1]);
  });
  new ResizeObserver(queueDraw).observe(map);
  loading.hidden = true;
  queueDraw();
})();
