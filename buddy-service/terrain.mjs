import {Buffer} from "node:buffer";
import {decode} from 'fast-png';
import catalog from '../resort-catalog.json' with {type:'json'};
import footprints from '../resort-fallback-footprints.json' with {type:'json'};
import {publicResortFence} from './fallback-fence.mjs';

// Only public resort centers are accepted. No device position or track is needed.
const areas = new Map();
for (const record of catalog.areas) {
  const [name,lon,lat,radius]=record;
  const id = lon.toFixed(5)+','+lat.toFixed(5);
  if (!areas.has(id) || radius > areas.get(id).radius) areas.set(id,{name,lon,lat,radius,record});
}
export function terrainRequest(id,env,version='v1') {
  if (!areas.has(id)||!['v1','v2'].includes(version)) return new Response(null,{status:404});
  // Independent versioned DO and cache; old clients keep the previous API.
  return env.TERRAIN.get(env.TERRAIN.idFromName(version+'/'+id)).fetch('https://terrain/'+(version==='v2'?'v2/':'')+id);
}
export async function generate({lon,lat,radius},read=async url=>{
  const response=await fetch(url,{signal:AbortSignal.timeout(15000)});
  if(!response.ok) throw Error('Elevation tile unavailable');
  return response.arrayBuffer();
}) {
  const east=111195*Math.cos(lat*Math.PI/180);
  const edge=Math.max(450,Math.ceil(radius*1.08));
  // Choose a resolution requiring at most four source tiles per resort.
  const yAt=v=>(1-Math.asinh(Math.tan(v*Math.PI/180))/Math.PI)/2;
  const span=Math.max(2*edge/east/360,yAt(lat-edge/111195)-yAt(lat+edge/111195));
  const zoom=Math.min(14,Math.floor(Math.log2(.98/span)));
  const count=2**zoom, n=193;
  const xs=[],ys=[],tiles=new Map();
  for(let i=0;i<n;i++){
    const d=(2*i/(n-1)-1)*edge;
    xs.push(((lon+d/east+180)/360*count)*256-.5);
    ys.push(yAt(lat-d/111195)*count*256-.5);
  }
  const pending=[];
  for(let x=Math.floor(xs[0]/256);x<=Math.floor(Math.ceil(xs[n-1])/256);x++)
    for(let y=Math.floor(ys[0]/256);y<=Math.floor(Math.ceil(ys[n-1])/256);y++){
      const url='https://s3.amazonaws.com/elevation-tiles-prod/terrarium/'+zoom+'/'+((x+count)%count)+'/'+y+'.png';
      pending.push(read(url).then(bytes=>{
        const tile=decode(new Uint8Array(bytes));
        if(tile.width!==256||tile.height!==256||tile.depth!==8||tile.channels<3) throw Error('Invalid elevation');
        tiles.set(x+','+y,tile);
      }));
    }
  await Promise.all(pending);
  function elevation(x,y){
    const {data,channels}=tiles.get(Math.floor(x/256)+','+Math.floor(y/256));
    const i=((y&255)*256+(x&255))*channels;
    return data[i]*256+data[i+1]+data[i+2]/256-32768;
  }
  const heights=Buffer.alloc(n*n*2);
  let offset=0,min=Infinity,max=-Infinity;
  for(const row of ys) for(const col of xs){
    const x=Math.floor(col),y=Math.floor(row),dx=col-x,dy=row-y;
    const line=j=>elevation(x,j)*(1-dx)+elevation(x+1,j)*dx;
    const h=Math.round((line(y)*(1-dy)+line(y+1)*dy)*4);
    min=Math.min(min,h);max=Math.max(max,h);
    heights.writeUInt16LE(h+16384,offset);offset+=2;
  }
  return {size:[n,n],geography:[lon,lat,east,111195],extent:[-edge,edge,-edge,edge],
    heights:heights.toString('base64'),base:4096+(min+max)/8};
}
export class ResortTerrain {
  constructor(state){ this.storage=state.storage; }
  async fetch(request){
    const path=new URL(request.url).pathname.slice(1);
    const v2=path.startsWith('v2/'),id=v2?path.slice(3):path;
    const area=areas.get(id);
    if(!area)return new Response(null,{status:404});
    try {
      const fence=v2?publicResortFence(area.record,footprints.points[id],catalog.reviewedBoundaryIDs||[]):null;
      const cacheKey=v2?'model-v2':'model';
      const stored=await this.storage.get(cacheKey);
      const cached=!fence||JSON.stringify(stored?.sessionBoundary)===JSON.stringify(fence)?stored:null;
      if(!cached)this.pending??=generate(fence?{...area,radius:fence.radius}:area).then(async model=>{
        if(fence)model={...model,sessionBoundary:fence};
        await this.storage.put(cacheKey,model);
        return model;
      }).finally(()=>{this.pending=null;});
      return Response.json(cached||await this.pending,{headers:{
        'Access-Control-Allow-Origin':'*','Cache-Control':'public, max-age=2592000',
        'X-Terrain-Cache':cached?'hit':'miss'
      }});
    } catch { return new Response(null,{status:503}); }
  }
}
