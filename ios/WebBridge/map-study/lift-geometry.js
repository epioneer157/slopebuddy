/* Convert cached OpenSkiData offsets (east/north metres) into the current map's east/south world.
   Match by exact normalized resort name and geography; no proximity-only guessing. */
(function(){
  const norm=s=>String(s||'').normalize('NFKC').trim().toLowerCase();
  const aliases={sugar:'Sugar Mountain Resort',beech:'Beech Mountain Resort'};
  window.slopeLiftFeatures=function(name,geography,curated){
    if(!Array.isArray(geography)||geography.length<4||!geography.every(Number.isFinite))return [];
    const [lon,lat,es,ns]=geography, wanted=norm(aliases[curated]||name);
    const candidates=(window.slopeCachedLiftCatalog||[]).filter(([n])=>norm(n)===wanted)
      .map(row=>({row,distance:Math.hypot((row[1]-lon)*es,(row[2]-lat)*ns)}))
      .filter(v=>v.distance<=2500).sort((a,b)=>a.distance-b.distance);
    if(!candidates.length)return [];
    const [,fromLon,fromLat,lines]=candidates[0].row;
    const sourceEast=111195*Math.cos(fromLat*Math.PI/180);
    return lines.filter(l=>l[2]?.length>=4).map(([label,,flat])=>[
      label||'','lift',Array.from({length:flat.length/2},(_,i)=>[(fromLon-lon)*es+flat[i*2]*es/sourceEast,(lat-fromLat)*ns-flat[i*2+1]*ns/111195])
    ]);
  };
})();
