// The location fix stays on-device. The resort index is derived from OpenSkiMap.
let resortIndex;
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

async function findNearbyResorts(coords) {
  if(!resortIndex){
    resortIndex=fetch('resort-catalog.json?v=0.5.15')
      .then(response=>{
        if(!response.ok)throw Error('Resort catalog unavailable');
        return response.json();
      })
      .catch(error=>{resortIndex=null;throw error});
  }
  const {areas}=await resortIndex;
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

// Web Mercator tiles are requested around the matched resort, not the GPS fix.
function resortTerrain(match,coords) {
  const aspect=1.5;
  const degrees=Math.PI/180;
  const latitudeScale=Math.cos(match.latitude*degrees);
  const widthMetres=Math.min(12500,Math.max(2600,match.radius*3.4));
  const zoom=Math.max(10,Math.min(14,Math.floor(Math.log2(40075016.7*latitudeScale*2.5/widthMetres))));
  const count=2**zoom;
  function project(lon,lat) {
    const mercator=Math.asinh(Math.tan(Math.max(-85,Math.min(85,lat))*degrees));
    return {x:(lon+180)/360*count,y:(1-mercator/Math.PI)/2*count};
  }
  const center=project(match.longitude,match.latitude);
  const width=widthMetres/(40075016.7*latitudeScale)*count,height=width/aspect;
  const left=center.x-width/2,top=center.y-height/2;
  const images=[];
  for(let y=Math.floor(top);y<top+height;y++){
    for(let x=Math.floor(left);x<left+width;x++){
      images.push({
        url:'https://a.tile.opentopomap.org/'+zoom+'/'+((x%count+count)%count)+'/'+y+'.png',
        style:{left:100*(x-left)/width+'%',top:100*(y-top)/height+'%',
          width:100/width+'%',height:100/height+'%'},
      });
    }
  }
  function point(coords) {
    const location=project(match.longitude+wrapLongitude(coords.longitude-match.longitude),coords.latitude);
    return {x:(location.x-left)/width*400,y:(location.y-top)/height*266.667};
  }
  return {images,marker:point(coords),point};
}

const resortMapCache='slope-resort-maps-v1';
function discardResortMap(url) {
  if('caches' in window)caches.open(resortMapCache).then(cache=>cache.delete(url)).catch(()=>{});
}
