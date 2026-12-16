// Match Resort.automaticFence and Map Studio; public resort geometry only.
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const hull=points=>{
  const sorted=[...points].sort((a,b)=>a[0]-b[0]||a[1]-b[1]).filter((p,i,a)=>!i||p[0]!==a[i-1][0]||p[1]!==a[i-1][1]);
  if(sorted.length<2)return sorted;
  const half=pts=>{const stack=[];for(const p of pts){while(stack.length>1&&cross(stack.at(-2),stack.at(-1),p)<=0)stack.pop();stack.push(p)}return stack};
  return [...half(sorted).slice(0,-1),...half([...sorted].reverse()).slice(0,-1)];
};
export function automaticFence(points,lat){
  if(!Number.isFinite(lat)||Math.abs(lat)>=89||!Array.isArray(points)||points.length<3||points.length>2000||points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||Math.hypot(...p)>50000))return null;
  const footprint=hull(points);if(footprint.length<3)return null;
  const n=16,r=100/Math.cos(Math.PI/n),offsets=Array.from({length:n},(_,i)=>[r*Math.cos((i+.5)*2*Math.PI/n),r*Math.sin((i+.5)*2*Math.PI/n)]);
  const fitted=hull(footprint.flatMap(p=>offsets.map(([x,y])=>[p[0]+x,p[1]+y])));
  const east=111195*Math.cos(lat*Math.PI/180);
  return {radius:Math.ceil(Math.max(...fitted.map(p=>Math.hypot(...p)))),rings:[fitted.flatMap(([x,y])=>[x/east*10000,y/111195*10000])]};
}
export function publicResortFence(area,points,reviewed=[]){
  const [name,lon,lat,radius,key,rings]=area,id=key||name,center=[lon,lat];
  if(!reviewed.includes(id)&&!['sugar','beech','marshall-hill'].includes(id)){
    const fitted=automaticFence(points,lat);
    if(fitted)return {center,radius:Math.max(radius,fitted.radius),rings:fitted.rings,type:'polygon',source:'mapped-trails-and-lifts',bufferMetres:100};
  }
  // Catalog polygons or mapped-area radius are the trusted fallback when
  // separate ski geometry doesn't exist. Do not invent a fence from handset GPS.
  return {center,radius,rings:rings||[],type:rings?.length?'polygon':'circle',source:reviewed.includes(id)||['sugar','beech'].includes(id)?'reviewed-catalog':'catalog-footprint'};
}
