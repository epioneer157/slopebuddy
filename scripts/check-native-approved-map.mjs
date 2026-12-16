// Exercise the actual app's approved-map loading path without WebView fetch.
// Pass a real published package and manifest to verify the full Park City data.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const app=fs.readFileSync('app.js','utf8'),locationJS=fs.readFileSync('resort-location.js','utf8');
const [manifestFile,packageFile]=process.argv.slice(2);
const rev='a'.repeat(64),mapRev='b'.repeat(64);
const height=Buffer.alloc(193*193*2);for(let i=0;i<height.length;i+=2)height.writeUInt16LE(16384+100*4,i);
const fixture={schema:'slopebuddy-map-v1',revision:mapRev,model:{size:[193,193],geography:[-111.54873,40.65434,84358,111195],extent:[-450,450,-450,450],min:100,max:102,heights:height.toString('base64')},paths:{runs:[['Main Run','intermediate',[10,20,30,40]]],lifts:[['Main Chair','chair_lift',[50,60,70,80]]]}};
const pkg=packageFile?JSON.parse(fs.readFileSync(packageFile)):fixture;
const manifest=manifestFile?JSON.parse(fs.readFileSync(manifestFile)):{revision:rev,maps:[{id:'ut-parkcitymountainresort',appId:'Park City Mountain Resort',revision:mapRev,area:['Park City Mountain Resort',-111.54873,40.65434,6293]}]};
const park=manifest.maps.find(e=>e.id==='ut-parkcitymountainresort');
const match={name:park.appId,longitude:park.area[1],latitude:park.area[2]};
const cache=new Map(),requests=[];
let failManifest=true,failPackage=true;
const window={slopeNative(action,kind,fields){assert.equal(action,'mapLibraryData');requests.push(kind);
  let body=null;if(kind==='manifest'){if(!failManifest)body=manifest;}
  else if(kind==='package'){assert.equal(fields.id,park.id);assert.equal(fields.revision,park.revision);if(!failPackage)body=pkg;}
  else if(kind==='catalog')body={areas:[park.area]};
  queueMicrotask(()=>window.slopeReceiveMapData(fields.request,body?Buffer.from(JSON.stringify(body)).toString('base64'):null));
}};
const ctx=vm.createContext({window,location:{protocol:'slopebuddy:'},atob,TextDecoder,Uint8Array,console,Math,Map,Set,setTimeout,clearTimeout,
  localStorage:{getItem:k=>cache.get(k)||null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)},
  fetch(){throw Error('WebView fetch must NOT be used')}});
vm.runInContext(locationJS,ctx);
vm.runInContext(app.slice(app.indexOf('function approvedViewerModel'),app.indexOf('function useTerrainModel')),ctx);
ctx.setMapLibraryRevision(manifest.revision);
await assert.rejects(ctx.loadApprovedMap('https://maps.example',match,manifest.revision),/catalog unavailable/);
failManifest=false;
await assert.rejects(ctx.loadApprovedMap('https://maps.example',match,manifest.revision),/Invalid approved map package/);
failPackage=false;
const model=await ctx.loadApprovedMap('https://maps.example',match,manifest.revision);
assert.equal(model.features.length,pkg.paths.runs.filter(x=>x[2]?.length>=4).length+pkg.paths.lifts.filter(x=>x[2]?.length>=4).length);
assert.ok(model.features.some(x=>x[0]&&x[1]!=='lift'));assert.ok(model.features.some(x=>x[1]==='lift'));assert.ok(model.trees.length>0);
assert.equal(model.heights,pkg.model.heights);assert.ok(Number.isFinite(model.base));
const before=requests.length;assert.equal(await ctx.loadApprovedMap('https://maps.example',match,manifest.revision),model);assert.equal(requests.length,before);
assert.ok((await ctx.loadResortIndex()).areas.length===1);
console.log('Native approved map loading passed: '+model.features.length+' trail/lift features, '+model.trees.length+' trees, manifest/package retry, cache, and no custom-scheme fetch.');
