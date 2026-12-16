// Apply reviewed Map Studio exports to the shared phone/Watch catalog.
// Usage: node scripts/import-map-studio.mjs <approved-map-library.json> [catalog.json]
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
export function importApprovedMaps(catalog, packages) {
  const areas=catalog.areas.map(a=>structuredClone(a));
  const ids=new Map(areas.map((a,i)=>[a[4]||a[0],i]));
  const pairKey=(a,b)=>JSON.stringify([a,b].sort());
  const pairs=new Map((catalog.connectedResortPairs||[]).map(p=>[pairKey(...p),p]));
  const choices=new Map();
  const reviewed=new Set(catalog.reviewedBoundaryIDs||[]);
  for(const pkg of packages){
    if(pkg.schema!=='slopebuddy-map-package-v2'||pkg.review?.status!=='approved')throw Error('Only approved Map Studio map packages may be imported');
    const boundary=pkg.sessionBoundary?.boundary;
    if(!boundary||!ids.has(boundary.appId))throw Error('Unknown app resort: '+boundary?.appId);
    reviewed.add(boundary.appId);
    const i=ids.get(boundary.appId);
    const a=areas[i];
    if(!Array.isArray(boundary.center)||boundary.center.length!==2||!boundary.center.every(Number.isFinite)||!Number.isFinite(boundary.radius)||boundary.radius<=0)throw Error('Invalid resort geometry');
    if(boundary.type==='polygon'&&(!boundary.rings?.length||boundary.rings.some(r=>r.length<6||r.length%2||!r.every(Number.isFinite))))throw Error('Invalid boundary rings');
    if(!['circle','polygon'].includes(boundary.type))throw Error('Invalid boundary type');
    areas[i]=[a[0],...boundary.center,boundary.radius,a[4],boundary.type==='polygon'?boundary.rings:[]];
    for(const neighbor of pkg.sessionBoundary.neighbors||[]){
      const other=neighbor.boundary?.appId;
      if(!ids.has(other)||other===boundary.appId)continue;
      const choice=pkg.review.boundaryDecisions?.[neighbor.pairKey]?.decision;
      if(!choice)continue;
      if(!['connected','separate'].includes(choice))throw Error('Unresolved conflict in approved map: '+neighbor.pairKey);
      const key=pairKey(boundary.appId,other);
      if(choices.has(key)&&choices.get(key)!==choice)throw Error('Conflicting approved decisions: '+key);
      choices.set(key,choice);
      if(choice==='connected')pairs.set(key,[boundary.appId,other]);
      else pairs.delete(key);
    }
  }
  return {...catalog,areas,reviewedBoundaryIDs:[...reviewed].sort(),connectedResortPairs:[...pairs.values()].map(p=>[...p].sort()).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [, ,source,target='resort-catalog.json']=process.argv;
  if(!source)throw Error('Usage: node scripts/import-map-studio.mjs <approved-map-library.json> [catalog.json]');
  const exported=JSON.parse(fs.readFileSync(source,'utf8'));
  const packages=exported.schema==='slopebuddy-map-library-v1'?exported.maps:[exported];
  const catalog=JSON.parse(fs.readFileSync(target,'utf8'));
  const next=importApprovedMaps(catalog,packages);
  fs.writeFileSync(target,JSON.stringify(next)+'\n');
  console.log('Imported',packages.length,'approved map(s);',next.connectedResortPairs.length,'explicit connected pairs.');
}
