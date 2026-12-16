// The location fix stays on-device. The resort index is derived from OpenSkiMap.
let resortIndex;
let mapLibraryRevision='',sharedManifestPromise;
function setMapLibraryRevision(revision){
  if(revision!==mapLibraryRevision){mapLibraryRevision=revision;resortIndex=null;sharedManifestPromise=null;}
}
// The iOS WebView uses a custom scheme; fetch can fail for these resources even
// when the native file/HTTPS endpoint is healthy. Use the existing iOS bridge.
let mapDataSequence=0;
const mapDataRequests=new Map();
window.slopeReceiveMapData=(request,encoded)=>{
  const pending=mapDataRequests.get(request);if(!pending)return;
  clearTimeout(pending.timer);mapDataRequests.delete(request);
  try{pending.resolve(encoded?JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)))):null)}
  catch(error){pending.reject(error)}
};
function nativeMapData(kind,fields={}){
  return new Promise((resolve,reject)=>{
    const request=++mapDataSequence;
    const timer=setTimeout(()=>{mapDataRequests.delete(request);reject(Error('Map request timed out'))},30000);
    mapDataRequests.set(request,{resolve,reject,timer});
    try{window.slopeNative('mapLibraryData',kind,{...fields,request})}
    catch(error){clearTimeout(timer);mapDataRequests.delete(request);reject(error)}
  });
}
function loadSharedMapManifest(revision=mapLibraryRevision){
  if(!revision||location.protocol!=='slopebuddy:')return Promise.resolve(null);
  if(!sharedManifestPromise){
    const attempt=nativeMapData('manifest').then(v=>v?.revision===revision?v:null).catch(()=>null);
    sharedManifestPromise=attempt;
    attempt.then(v=>{if(!v&&sharedManifestPromise===attempt)sharedManifestPromise=null});
  }
  return sharedManifestPromise;
}

const metresPerDegree=111195;
const wrapLongitude=longitude=>((longitude+540)%360)-180;

function distanceToResort(area,coords) {
  const [,lon,lat,radius,,rings]=area;
  const longitudeScale=metresPerDegree*Math.cos(lat*Math.PI/180);
  const x=wrapLongitude(coords.longitude-lon)*longitudeScale;
  const y=(coords.latitude-lat)*metresPerDegree;
  const distance=Math.hypot(x,y);
  if(!rings.length)return Math.max(0,distance-radius);
  if(distance>radius+2500)return distance-radius;

  let nearest=Infinity;
  for(const ring of rings){
    let inside=false;
    for(let i=0,j=ring.length-2;i<ring.length;j=i,i+=2){
      const ax=ring[j]*longitudeScale/10000,ay=ring[j+1]*metresPerDegree/10000;
      const bx=ring[i]*longitudeScale/10000,by=ring[i+1]*metresPerDegree/10000;
      if(((ay>y)!==(by>y))&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
      const dx=bx-ax,dy=by-ay;
      const fraction=Math.min(1,Math.max(0,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)));
      nearest=Math.min(nearest,Math.hypot(x-ax-fraction*dx,y-ay-fraction*dy));
    }
    if(inside)return 0;
  }
  return nearest;
}

function closestApprovedMap(entries,id,lon,lat){
  let found=null,best=.15;
  for(const entry of entries||[]){
    if(entry.appId!==id||!Array.isArray(entry.area))continue;
    const distance=Math.hypot(entry.area[1]-lon,entry.area[2]-lat);
    if(distance<best){found=entry;best=distance;}
  }
  return found;
}
function loadResortIndex() {
  if(!resortIndex){
    resortIndex=(location.protocol==='slopebuddy:'&&window.slopeNative?
      nativeMapData('catalog'):fetch('resort-catalog.json?v=0.5.15').then(response=>{
        if(!response.ok)throw Error('Resort catalog unavailable');
        return response.json();
      }))
      .then(async data=>{
        const manifest=await loadSharedMapManifest();
        return {...data,areas:data.areas.map(a=>closestApprovedMap(manifest?.maps,a[4]||a[0],a[1],a[2])?.area||a)};
      })
      .catch(error=>{resortIndex=null;throw error});
  }
  return resortIndex;
}

// Explicitly supported neighboring maps. These do not change resort detection or session ownership.
const overlappingResortPairs=[
  ['Snowbird','Alta Ski Area'],
  ['Three Summits','Summit West'],
  ['Sugar Bowl Resort','Donner Ski Ranch'],
  ['Donner Ski Ranch','Boreal Mountain Resort'],
];
let connectedResortPairs=[];
function setConnectedResortPairs(pairs){connectedResortPairs=Array.isArray(pairs)?pairs.filter(p=>Array.isArray(p)&&p.length===2&&p.every(id=>typeof id==='string')):[];}
function connectedResortIDs(id){
  if(!id)return new Set();
  const seen=new Set([id]),pending=[id];
  while(pending.length){const current=pending.pop();for(const pair of connectedResortPairs)if(pair.includes(current))for(const next of pair)if(!seen.has(next)){seen.add(next);pending.push(next);}}
  return seen;
}
function sameSessionResort(a,b){return !!a&&!!b&&connectedResortIDs(a).has(b);}
const resortMapLabel=name=>({'Alta Ski Area':'Alta','Sugar Bowl Resort':'Sugar Bowl','Boreal Mountain Resort':'Boreal'}[name]||name);
function neighboringMapNames(match){
  const id=match?.key||match?.name;return [...new Set([...connectedResortIDs(id)].filter(x=>x!==id).concat(overlappingResortPairs.flatMap(([a,b])=>match?.name===a?[b]:match?.name===b?[a]:[])))];
}
function overlappingMapChoices(match,areas){
  if(!match)return [];
  const neighbors=neighboringMapNames(match);
  return [match,...neighbors.flatMap(name=>{
    const area=areas.find(area=>(area[4]||area[0])===name||area[0]===name);
    if(!area)return [];
    const [nameOfResort,longitude,latitude,radius,key]=area;
    return [{name:nameOfResort,longitude,latitude,radius,key}];
  })];
}

async function findNearbyResorts(coords) {
  const {areas}=await loadResortIndex();
  const tolerance=Math.min(1000,Math.max(160,coords.accuracy+90));
  const seen=new Set();
  return areas.map(area=>({area,distance:distanceToResort(area,coords)}))
    .filter(candidate=>candidate.distance<=tolerance)
    .sort((first,second)=>first.distance-second.distance)
    .flatMap(({area:[name,longitude,latitude,radius,key]})=>{
      const identity=name.normalize('NFKC').toLowerCase();
      if(seen.has(identity))return [];
      seen.add(identity);
      return [{name,longitude,latitude,radius,key}];
    });
}

// Project map imagery, tracks and markers into the same summit-up viewport.
function resortTerrain(match,coords,features=[],alignment) {
  const aspect=1.5;
  const degrees=Math.PI/180;
  const latitudeScale=Math.max(.08,Math.cos(match.latitude*degrees));
  const resortWidth=Math.min(12500,Math.max(2600,match.radius*3.4))/(40075016.7*latitudeScale);
  function world(coords) {
    const longitude=match.longitude+wrapLongitude(coords.longitude-match.longitude);
    const mercator=Math.asinh(Math.tan(Math.max(-85,Math.min(85,coords.latitude))*degrees));
    return {x:(longitude+180)/360,y:(1-mercator/Math.PI)/2};
  }
  const center=world(match);
  let angle=0;
  if(alignment){
    const summit=world(alignment.summit),base=world(alignment.base);
    const x=summit.x-base.x,y=summit.y-base.y;
    if(Math.hypot(x,y)>.0000005)angle=-Math.PI/2-Math.atan2(y,x);
  }
  const c=Math.cos(angle),s=Math.sin(angle);
  const orient=({x,y})=>({x:(x-center.x)*c-(y-center.y)*s,y:(x-center.x)*s+(y-center.y)*c});
  const unorient=({x,y})=>({x:center.x+x*c+y*s,y:center.y-x*s+y*c});
  const resortBounds=alignment?.bounds||[];
  const fitResort=resortBounds.length>0;
  const radius=fitResort?0:resortWidth/2;
  let left=-radius,right=radius,top=-radius/aspect,bottom=radius/aspect;
  for(const coords of [...resortBounds,...features]){
    const position=orient(world(coords));
    const margin=resortWidth*.06;
    left=Math.min(left,position.x-margin);
    right=Math.max(right,position.x+margin);
    top=Math.min(top,position.y-margin);
    bottom=Math.max(bottom,position.y+margin);
  }
  const width=Math.max(right-left,(bottom-top)*aspect),height=width/aspect;
  left=(left+right-width)/2;
  top=(top+bottom-height)/2;
  const zoom=Math.max(0,Math.min(14,Math.floor(Math.log2(2.5/width))));
  const count=2**zoom;
  const corners=[{x:left,y:top},{x:left+width,y:top},{x:left,y:top+height},{x:left+width,y:top+height}].map(unorient);
  const xs=corners.map(corner=>corner.x),ys=corners.map(corner=>corner.y);
  function imageStyle(origin,imageWidth,imageHeight) {
    const position=orient(origin);
    return {left:100*(position.x-left)/width+'%',top:100*(position.y-top)/height+'%',
      width:100*imageWidth/width+'%',height:100*imageHeight/height+'%',
      transform:'rotate('+angle+'rad)',transformOrigin:'top left'};
  }
  const images=[];
  for(let y=Math.max(0,Math.floor(Math.min(...ys)*count));y<Math.min(count,Math.max(...ys)*count);y++){
    for(let x=Math.floor(Math.min(...xs)*count);x<Math.max(...xs)*count;x++){
      images.push({
        url:'https://a.tile.opentopomap.org/'+zoom+'/'+((x%count+count)%count)+'/'+y+'.png',
        style:imageStyle({x:x/count,y:y/count},1/count,1/count),
      });
    }
  }
  function mappedImage(northWest,northEast) {
    const origin=world(northWest);
    const imageWidth=world(northEast).x-origin.x;
    return imageStyle(origin,imageWidth,imageWidth/aspect);
  }
  function point(coords) {
    const location=orient(world(coords));
    return {x:(location.x-left)/width*400,y:(location.y-top)/height*266.667};
  }
  return {images,marker:point(coords),point,mappedImage};
}

const resortMapCache='slope-resort-maps-v1';
function discardResortMap(url) {
  if('caches' in window)caches.open(resortMapCache).then(cache=>cache.delete(url)).catch(()=>{});
}
