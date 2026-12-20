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
  // Separate overlay/camera state; Classic leaves the original renderer untouched.
  const cinema=document.createElement('canvas');
  Object.assign(cinema.style,{position:'absolute',inset:'0',width:'100%',height:'100%',zIndex:'4',pointerEvents:'none',display:'none'});
  map.append(cinema);
  let cinemaRoutes=[],cinemaFrame=null,cinemaPrevious=null,classicView=null,capture=null,recording=false;
  let cinemaZoomFactor=1,cinemaAutoZoom=2.4;
  const project=(point,w,h)=>{const v=new THREE.Vector3(...point).project(camera);return [(v.x+1)*w/2,(1-v.y)*h/2]};
  const world=p=>p&&track.point([p.longitude,p.latitude]);
  function clearCinema(){
    cinemaRoutes=[];cinemaFrame=null;cinemaPrevious=null;cinemaZoomFactor=1;replayPosition=null;cinema.style.display='none';track.canvas.style.visibility='';
    if(classicView){target.copy(classicView.target);yaw=classicView.yaw;pitch=classicView.pitch;zoom=classicView.zoom;classicView=null}
    if(recording)finishRecording('Replay closed before export finished.');
    queueDraw();
  }
  window.addEventListener('message',event=>{
    if(event.source!==parent||!trustedMapOrigin(event.origin)||!sugarSessionView)return;
    if(event.data?.type==='slope-replay-zoom'){adjustReplayZoom(event.data.factor);return}
    if(event.data?.type==='slope-cinematic-export'){startRecording();return}
    if(event.data?.type!=='slope-cinematic')return;
    const message=event.data.scene;
    if(message?.type==='clear'){clearCinema();return}
    if(message?.type==='routes'){
      if(!classicView)classicView={target:target.clone(),yaw,pitch,zoom};
      cinemaRoutes=(message.routes||[]).slice(0,5).map(r=>({name:String(r.name).slice(0,40),color:r.color,lines:r.intervals.map(i=>({a:world(i.a),b:world(i.b),speed:i.b.speed}))}));
      cinema.style.display='block';track.canvas.style.visibility='hidden';replayPosition=null;cinemaPrevious=null;
    }
    if(message?.type==='frame'&&message.sample?.position?.every(Number.isFinite)){cinemaFrame=message;queueDraw()}
  });
  // Time-based damping and an angular speed limit keep the camera independent of individual turns.
  function smoothCameraAngle(current,desired,dt){
    const delta=((desired-current+180)%360+360)%360-180;
    const eased=delta*(1-Math.exp(-dt/1.25));
    return current+Math.max(-25*dt,Math.min(25*dt,eased));
  }
  function updateCinemaCamera(now){
    if(!cinemaFrame)return false;
    const {sample,mode,peers,elapsed,total}=cinemaFrame,point=track.point(sample.position);
    if(!point)return false;
    // Stable per-descent course heading, never the skier's momentary GPS tangent.
    const bearing=Number.isFinite(sample.courseHeading)?sample.courseHeading-baseYaw:cinemaPrevious?.bearing??yaw;
    const progress=total?clamp(elapsed/total,0,1):0,phase=progress*3;
    const blend=(a,b,t)=>a+(b-a)*t;
    const ease=t=>t*t*(3-2*t);
    const shot=mode==='cinematic'?Math.min(2,Math.floor(phase)):0;
    let angle=mode==='overhead'?0:mode==='flyover'?bearing+25+60*ease(progress):mode==='follow'?bearing:mode==='buddies'?bearing+25:([bearing+45,bearing,bearing-45][shot]);
    let incline=mode==='overhead'?89:mode==='flyover'?58:mode==='follow'?32:mode==='buddies'?65:[49,31,61][shot];
    let magnification=mode==='overhead'?1.9:mode==='flyover'?2.0:mode==='follow'?4.0:mode==='buddies'?1.7:[2.4,3.8,2.1][shot];
    if(mode==='cinematic'&&shot<2){const u=ease(clamp((phase-shot-.55)/.45,0,1));angle=blend(angle,[bearing,bearing-45][shot],u);incline=blend(incline,[31,61][shot],u);magnification=blend(magnification,[3.8,2.1][shot],u)}
    const destination=new THREE.Vector3(...point);
    if(mode==='buddies'){const positions=[point,...(peers||[]).filter(Boolean).map(p=>track.point(p.position)).filter(Boolean)];const bounds=new THREE.Box3();positions.forEach(p=>bounds.expandByPoint(new THREE.Vector3(...p)));bounds.getCenter(destination);const span=bounds.getSize(new THREE.Vector3());magnification=clamp(viewHeight(map.clientWidth/map.clientHeight)/Math.max(300,span.length()*1.8),1,3)}
    cinemaAutoZoom=magnification;
    magnification=clamp(magnification*cinemaZoomFactor,.65,8);
    const first=!cinemaPrevious,dt=first?1/60:clamp((now-cinemaPrevious.now)/1000,0,.05);
    // Only initial entry positions the camera immediately; all camera mode changes ease.
    if(first){target.copy(destination);yaw=angle;pitch=incline;zoom=magnification;}
    else {
      const distance=target.distanceTo(destination),viewRadius=viewHeight(map.clientWidth/map.clientHeight)/Math.max(zoom,1)*.28;
      const positionFactor=Math.max(1-Math.exp(-dt/.20),distance>viewRadius?1-viewRadius/distance:0);
      target.lerp(destination,positionFactor);
      yaw=smoothCameraAngle(yaw,angle,dt);
      pitch=blend(pitch,incline,1-Math.exp(-dt/.65));
      zoom=blend(zoom,magnification,1-Math.exp(-dt/.65));
    }
    cinemaPrevious={now,bearing};
    const angularError=Math.abs(((angle-yaw+180)%360+360)%360-180);
    return angularError>.1||target.distanceTo(destination)>.3||Math.abs(pitch-incline)>.1||Math.abs(zoom-magnification)>.005;
  }
  function drawCinema(w,h){
    if(!cinemaFrame||!cinemaRoutes.length)return;
    const dpr=Math.min(devicePixelRatio,1.5),pw=Math.round(w*dpr),ph=Math.round(h*dpr);
    if(cinema.width!==pw||cinema.height!==ph){cinema.width=pw;cinema.height=ph}
    const ctx=cinema.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    ctx.lineJoin='round';ctx.lineCap='round';
    const samples=[cinemaFrame.sample,...(cinemaFrame.mode==='buddies'?cinemaFrame.peers:[])];
    const colorFor=(speed,fallback)=>Number.isFinite(speed)&&cinemaFrame.speedColor?('hsl('+clamp(205-speed*5.5,2,205)+',90%,53%)'):fallback;
    cinemaRoutes.slice(0,samples.length).forEach((r,k)=>{
      const p=samples[k];if(!p)return;
      const end=Math.min(p.index,r.lines.length-1),stride=Math.max(1,Math.ceil((end+1)/2500));
      for(let i=0;i<=end;i+=stride){
        const l=r.lines[i];if(!l?.a||!l?.b)continue;
        const a=project(l.a,w,h),b=project(i===end?track.point(p.position)||l.b:l.b,w,h);
        ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.strokeStyle='rgba(13,46,72,.8)';ctx.lineWidth=5.5;ctx.stroke();ctx.strokeStyle=k===0?colorFor(l.speed,r.color):r.color;ctx.lineWidth=3.3;ctx.stroke();
      }
      const marker=track.point(p.position);if(!marker)return;
      const [x,y]=project(marker,w,h);ctx.beginPath();ctx.arc(x,y,8,0,Math.PI*2);ctx.fillStyle=r.color;ctx.fill();ctx.lineWidth=2.5;ctx.strokeStyle='white';ctx.stroke();
      if(cinemaFrame.mode==='buddies'){ctx.font='bold 12px system-ui';ctx.fillStyle='#173d58';ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.strokeText(r.name,x+12,y-9);ctx.fillText(r.name,x+12,y-9)}
    });
    if(capture){
      const {ctx:out,canvas:output}=capture,ow=output.width,oh=output.height;
      out.fillStyle='#d7eafa';out.fillRect(0,0,ow,oh);
      out.drawImage(canvas,0,0,ow,oh);out.drawImage(cinema,0,0,ow,oh);
      out.fillStyle='rgba(8,39,65,.84)';out.fillRect(0,oh-74,ow,74);
      out.fillStyle='#fff';out.font='bold 20px system-ui';out.fillText('SlopeBuddy  ·  '+resortName,16,oh-45);
      const p=cinemaFrame.sample;out.font='15px system-ui';out.fillText((p.speed==null?'—':(p.speed*2.23694).toFixed(1))+' mph   ·   '+(p.elevation==null?'—':Math.round(p.elevation*3.28084))+' ft elevation   ·   '+Math.round(p.vertical)+' ft descent',16,oh-18);
    }
  }
  function sendExport(result){parent.postMessage({type:'slope-cinematic-export-result',...result},mapTargetOrigin)}
  function finishRecording(error){
    if(!capture)return;const current=capture;capture=null;recording=false;clearTimeout(current.timer);
    if(error)current.error=error;
    if(current.recorder.state!=='inactive')current.recorder.stop();
    current.stream.getTracks().forEach(t=>t.stop());
  }
  function startRecording(){
    if(recording)return;
    if(!cinemaFrame||!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream){sendExport({error:'Video export is unavailable on this device.'});return}
    try{
      const output=document.createElement('canvas'),ratio=map.clientWidth/map.clientHeight;if(!Number.isFinite(ratio)||ratio<=0)throw Error('map not ready');
      output.width=ratio>=1?960:Math.round(960*ratio/2)*2;output.height=ratio>=1?Math.round(960/ratio/2)*2:960;
      const stream=output.captureStream(24),mime=['video/mp4','video/webm;codecs=vp8','video/webm'].find(m=>MediaRecorder.isTypeSupported(m));
      if(!mime){stream.getTracks().forEach(t=>t.stop());throw Error('unsupported')}
      const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:2600000}),chunks=[];
      const current={canvas:output,ctx:output.getContext('2d'),stream,recorder,error:null};capture=current;recording=true;
      recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
      recorder.onerror=()=>finishRecording('Could not record this highlight.');
      recorder.onstop=()=>{if(current.error){sendExport({error:current.error});return}const blob=new Blob(chunks,{type:mime.split(';')[0]});if(!blob.size||blob.size>17e6){sendExport({error:'Could not create a shareable video.'});return}const reader=new FileReader();reader.onload=()=>sendExport({data:String(reader.result).split(',')[1],mime:blob.type});reader.onerror=()=>sendExport({error:'Could not read the video.'});reader.readAsDataURL(blob)};
      recorder.start(1000);current.timer=setTimeout(()=>finishRecording(),15000);queueDraw();
    }catch{if(capture)finishRecording('Video export could not start.');else sendExport({error:'Video export could not start on this device.'})}
  }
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
    const cameraMoving=updateCinemaCamera(performance.now());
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
    if(!cinemaFrame&&!fittedInitial){
      fittedInitial=true;
      if(track.pointCount>1)fittedTrack=true;
      if(fit(track.pointCount>1?track.segments.flat():samplePoints))return;
    }
    if(!cinemaFrame&&!fittedTrack&&track.pointCount>1&&!interactive){
      fittedTrack=true;
      if(fit(track.segments.flat()))return;
    }
    if (renderer) renderer.render(scene, camera);
    else software.draw(camera);
    drawLiftLines(w,h);
    if(cinemaFrame)drawCinema(w,h);else track.draw(camera,w,h);
    if(recording||cameraMoving)queueDraw();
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
  function adjustReplayZoom(factor){
    if(!Number.isFinite(factor)||factor<=0)return;
    if(cinemaFrame){
      cinemaZoomFactor=clamp(cinemaAutoZoom*cinemaZoomFactor*factor,.65,8)/cinemaAutoZoom;
      queueDraw();
    }else if(replayPosition){
      const point=track.point(replayPosition);
      if(point)target.set(...point);
      zoomTo(zoom*factor);
      queueDraw();
    }
  }
  function zoomTo(next,x=map.clientWidth/2,y=map.clientHeight/2) {
    if(cinemaFrame){adjustReplayZoom(next/zoom);return}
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
    if(cinemaFrame){cinemaZoomFactor=1;queueDraw();return}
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
      if(cinemaFrame){if(before.distance>4)adjustReplayZoom(after.distance/before.distance);return}
      if(before.distance>4)zoomTo(zoom*after.distance/before.distance,before.x,before.y);
      shiftTarget(before.x-after.x,before.y-after.y,viewHeight(map.clientWidth/map.clientHeight)/map.clientHeight/zoom);
      queueDraw();
    }else{
      pointers.set(event.pointerId,next);
      if(cinemaFrame)return;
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
  if(sugarSessionView)parent.postMessage({type:"slope-cinematic-ready"},mapTargetOrigin);
  queueDraw();
})();
