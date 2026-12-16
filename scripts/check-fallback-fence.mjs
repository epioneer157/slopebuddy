import assert from 'node:assert/strict';
import catalog from '../resort-catalog.json' with {type:'json'};
import footprints from '../resort-fallback-footprints.json' with {type:'json'};
import {automaticFence,publicResortFence} from '../buddy-service/fallback-fence.mjs';
import {importApprovedMaps} from './import-map-studio.mjs';
const pointKey=a=>a[1].toFixed(5)+','+a[2].toFixed(5);
const areas=new Map(catalog.areas.map(a=>[pointKey(a),a]));
const near=(p,ring)=>{
  let inside=false,nearest=Infinity;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [ax,ay]=ring[j],[bx,by]=ring[i],dx=bx-ax,dy=by-ay;
    if((ay>p[1])!==(by>p[1])&&p[0]<(bx-ax)*(p[1]-ay)/(by-ay)+ax)inside=!inside;
    const t=Math.min(1,Math.max(0,((p[0]-ax)*dx+(p[1]-ay)*dy)/(dx*dx+dy*dy||1)));
    nearest=Math.min(nearest,Math.hypot(p[0]-ax-t*dx,p[1]-ay-t*dy));
  }
  return [inside,nearest];
};
let fit=0;
for(const [key,points] of Object.entries(footprints.points)){
  assert(areas.has(key),'No private or unknown resort centers');
  const area=areas.get(key),fence=automaticFence(points,area[2]);
  assert(fence&&fence.radius>0);
  const ring=fence.rings[0],xy=Array.from({length:ring.length/2},(_,i)=>[ring[2*i]*111195*Math.cos(area[2]*Math.PI/180)/10000,ring[2*i+1]*111195/10000]);
  for(const point of points){const [inside,clearance]=near(point,xy);assert(inside&&clearance>=99.98,key+' must enclose mapped geometry with 100m clearance');}
  assert(xy.every(p=>Math.hypot(...p)<=fence.radius+.01));
  const effective=publicResortFence(area,points);
  if(!['sugar','beech'].includes(area[4])){assert.equal(effective.source,'mapped-trails-and-lifts');assert.deepEqual(effective.rings,fence.rings);fit++}
  else assert.deepEqual(effective.rings,area[5]);
  assert.deepEqual(publicResortFence(area,points,[area[4]||area[0]]).rings,area[5]||[]);
}
const circle=['Example resort',-100,35,700,null,[]];
assert.equal(publicResortFence(circle,null).type,'circle');
assert.equal(publicResortFence(circle,null).radius,700);
assert.equal(automaticFence([[0,0],[1,1],[2,2]],35),null);
assert.equal(automaticFence([[0,0],[100000,1],[2,2]],35),null);
const big=catalog.areas.find(a=>a[0]==='Big Sky Resort');
const {reviewedBoundaryIDs}=importApprovedMaps(catalog,[{schema:'slopebuddy-map-package-v2',review:{status:'approved'},sessionBoundary:{boundary:{appId:big[4]||big[0],center:big.slice(1,3),radius:big[3],type:'polygon',rings:big[5]},neighbors:[]}}]);
assert(reviewedBoundaryIDs.includes('Big Sky Resort'));
assert.deepEqual(publicResortFence(big,footprints.points[pointKey(big)],reviewedBoundaryIDs).rings,big[5]);
console.log('Verified',fit,'auto-fitted resort footprints, 100 m clearance, curated/reviewed preservation, and safe catalog fallback.');
