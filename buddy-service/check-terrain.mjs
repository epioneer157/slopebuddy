import {generate,ResortTerrain,terrainRequest} from './terrain.mjs';
import assert from 'node:assert/strict';
import catalog from '../resort-catalog.json' with {type:'json'};
import {readFileSync} from 'node:fs';

const [,lon,lat,radius]=catalog.areas.find(r=>r[0]==='Ober Mountain');
const id=lon.toFixed(5)+','+lat.toFixed(5);
const env={TERRAIN:{idFromName:key=>key,get:()=>({fetch:url=>url})}};
for(const [,x,y] of catalog.areas) {
  const key=x.toFixed(5)+','+y.toFixed(5);
  assert.equal(terrainRequest(key,env),'https://terrain/'+key);
}
assert.equal(terrainRequest('unknown',env).status,404);
const tile=process.argv[2]?readFileSync(process.argv[2]):await (await fetch(
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/1097/1612.png')).arrayBuffer();
const times=[];
for(let i=0;i<10;i++){
  const t=performance.now();
  const model=await generate({lon,lat,radius},async url=>{
    assert.ok(url.endsWith('/12/1097/1612.png'));
    return tile;
  });
  times.push(performance.now()-t);
  assert.equal(Buffer.from(model.heights,'base64').length,193*193*2);
  assert.ok(model.base-4096>500&&model.base-4096<1300);
}
console.log({areas:catalog.areas.length,ms:times,mean:times.reduce((a,b)=>a+b)/times.length});
let downloads=0;
global.fetch=async()=>{downloads++;return new Response(tile)};
const store=new Map();
const request=new Request('https://terrain/'+id);
const serve=()=>new ResortTerrain({storage:{get:key=>store.get(key),put:(key,value)=>store.set(key,value)}}).fetch(request);
assert.equal((await serve()).headers.get('X-Terrain-Cache'),'miss');
assert.equal((await serve()).headers.get('X-Terrain-Cache'),'hit');
assert.equal(downloads,1);
