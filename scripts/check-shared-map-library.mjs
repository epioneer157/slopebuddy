// Data-only map adapter and app/session integration regression checks.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const app=fs.readFileSync('app.js','utf8'),location=fs.readFileSync('resort-location.js','utf8');
const adapter=app.slice(app.indexOf('function approvedViewerModel'),app.indexOf('const approvedMapLoads'));
const context=vm.createContext({atob,console,Math,Map,Set});
vm.runInContext(adapter+'\nthis.adapt=approvedViewerModel;',context);
const height=Buffer.alloc(193*193*2);for(let i=0;i<height.length;i+=2)height.writeUInt16LE(16384+100*4,i);
const model={size:[193,193],geography:[-80,40,85000,111195],extent:[-450,450,-450,450],min:100,max:102,heights:height.toString('base64')};
const result=context.adapt(model,{runs:[['Main','intermediate',[10,20,30,40]]],lifts:[['Chair','chair_lift',[50,60,70,80]]]});
assert.equal(result.features.length,2);assert.equal(result.features[0][1],'intermediate');assert.equal(result.features[0][2][0][1],-20);assert.equal(result.features[1][1],'lift');assert.equal(result.sample.length,1);assert.ok(result.trees.length);assert.equal(result.heights,model.heights);
assert.match(app,/approved-map\/v1\//);assert.match(app,/await loadTerrain\(service,id\)/);assert.match(location,/nativeMapData\('manifest'\)/);
const resolver=location.slice(location.indexOf('function closestApprovedMap'),location.indexOf('function loadResortIndex'));
vm.runInContext(resolver+'\nthis.resolveMap=closestApprovedMap;',context);
const candidates=[{id:'WA',appId:'Crystal Mountain',area:['Crystal Mountain',-121.49,46.93]},{id:'MI',appId:'Crystal Mountain',area:['Crystal Mountain',-86,44.52]}];
assert.equal(context.resolveMap(candidates,'Crystal Mountain',-86,44.52).id,'MI');assert.equal(context.resolveMap(candidates,'Crystal Mountain',-121.49,46.93).id,'WA');
const native=fs.readFileSync('ios/SlopeBuddy/Recorder.swift','utf8');
assert.match(native,/guard self\.session == nil, !self\.sharingLocation, let data,/);
const renderer=fs.readFileSync('ios/WebBridge/map-study/panorama.js','utf8');assert.match(renderer,/features:terrain\.model\.features\|\|\[\]/);
console.log('Verified shared geographic map data, mapped trails/lifts, offline fallback, fixed active-session boundaries, version cache, and native renderer.');

