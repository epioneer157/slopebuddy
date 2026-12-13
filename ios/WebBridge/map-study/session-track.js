/* global THREE */
const sugarSessionView = new URLSearchParams(location.search).get('session') === '1';
const sugarSessionUpdates = [];
const mapOrigin=location.protocol==='slopebuddy:'?'null':location.origin;
const mapTargetOrigin=mapOrigin==='null'?'*':mapOrigin;

if (sugarSessionView) {
  document.documentElement.classList.add('session-map');
  window.addEventListener('message', event => {
    if (event.origin !== mapOrigin || event.source !== window.parent ||
      event.data?.type !== 'slope-session-map') return;
    sugarSessionUpdates.push(event.data);
    window.dispatchEvent(new Event('slope-map-update'));
  });
}

class SugarSessionTrack {
  constructor(map, data, height, sampleSegments, requestFrame, setInteractive) {
    this.height = height;
    this.segments = [];
    this.position = null;
    this.pointCount = 0;
    this.buddies=[];
    this.demoStart=null;
    this.historyBuddies=null;
    this.focusedSegments=null;
    this.example=false;
    this.localSample=false;
    this.latest=null;
    this.origin = data.geography;
    this.extent = data.extent;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'session-track';
    this.canvas.setAttribute('aria-hidden','true');
    this.canvas.setAttribute('role','img');
    map.append(this.canvas);
    this.ctx = this.canvas.getContext('2d');

    this.demoCourse=this.courseFrom(sampleSegments.flat().map(fix=>this.point([fix.longitude,fix.latitude])).filter(Boolean));
    this.demoPosition=this.onCourse(.88,this.demoCourse);
    const receive = () => {
      for (const message of sugarSessionUpdates.splice(0)) {
        this.latest=message;
        setInteractive(message.interactive);
        if(!this.localSample||message.additions.length)this.receive(message);
      }
      requestFrame();
    };
    window.addEventListener('slope-map-update', receive);
    receive();
  }

  point(coordinates) {
    if (!Array.isArray(coordinates)) return null;
    const [longitude, latitude] = coordinates;
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return null;
    const [originLon, originLat, eastScale, northScale] = this.origin;
    const x = (longitude - originLon) * eastScale;
    const z = (originLat - latitude) * northScale;
    const [west, east, north, south] = this.extent;
    if (x < west || x > east || z < north || z > south) return null;
    return [x, this.height(x, z) + 8, z];
  }

  receive(message) {
    this.focusedSegments=Array.isArray(message.focusedSegments)?new Set(message.focusedSegments):null;
    if (message.reset) {
      this.routeKey=null;
      this.segments = [];
      this.pointCount = 0;
    }
    for (const {index,points} of message.additions) {
      const segment = this.segments[index] ??= [];
      for (const coordinates of points) {
        const point = this.point(coordinates);
        const previous = segment.at(-1);
        if (previous && point) {
          const [x0, , z0] = previous;
          const [x1, , z1] = point;
          const intervals = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 10);
          for (let i = 1; i < intervals; i++) {
            const t = i / intervals;
            const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
            segment.push([x, this.height(x, z) + 8, z]);
          }
        }
        segment.push(point);
        if (point) this.pointCount++;
      }
    }
    const example=!!message.example;
    if(example&&!this.example)this.demoStart=performance.now();
    if(!example)this.demoStart=null;
    this.example=example;
    this.position=example?this.demoPosition:this.point(message.location);
    this.buddies=(message.buddies||[]).map(({name,longitude,latitude,safety})=>({
      name,point:this.point([longitude,latitude]),safety,
    })).filter(buddy=>buddy.point);
    this.describe();
  }

  describe() {
    const label=this.historyBuddies?
      (this.pointCount>1?'Saved GPS track with simulated buddies Alex and Sam':'Simulated buddies Alex and Sam'):
      this.example?'Sample GPS track with You, Alex and Sam':
      [this.pointCount>1&&(this.focusedSegments?'GPS track with selected run highlighted':'GPS track'),this.position&&'current position'].filter(Boolean).join(' and ');
    this.canvas.setAttribute('aria-hidden',String(!label));
    if(label)this.canvas.setAttribute('aria-label',label);
  }

  courseFrom(points) {
    let length=0;
    const steps=points.map((point,index)=>{
      const last=points[index-1];
      if(last)length+=Math.hypot(point[0]-last[0],point[2]-last[2]);
      return {point,distance:length};
    });
    return {steps,length};
  }

  toggleHistoryBuddies() {
    if(this.historyBuddies){
      this.historyBuddies=null;
    }else{
      let longest={length:0};
      for(const segment of this.segments){
        let section=[];
        for(const point of [...(segment||[]),null]){
          if(point){
            section.push(point);
            continue;
          }
          if(section.length>1){
            if(section[0][1]<section.at(-1)[1])section.reverse();
            const course=this.courseFrom(section);
            if(course.length>longest.length)longest=course;
          }
          section=[];
        }
      }
      this.historyBuddies={start:performance.now(),course:longest.length?longest:this.demoCourse};
    }
    this.describe();
    return !!this.historyBuddies;
  }

  sample(segments) {
    this.localSample=segments.length>0;
    this.receive({reset:true,example:this.localSample,location:this.latest?.location,additions:segments.map((segment,index)=>({
      index,points:segment.map(({longitude,latitude})=>[longitude,latitude]),
    }))});
  }

  onCourse(progress,course) {
    const {length,steps}=course;
    if(!steps.length)return null;
    const distance=Math.max(0,Math.min(1,progress))*length;
    const index=steps.findIndex(step=>step.distance>=distance);
    const end=steps[Math.max(0,index)];
    if(index<=0)return end.point;
    const start=steps[index-1];
    const t=(distance-start.distance)/(end.distance-start.distance||1);
    const x=start.point[0]+(end.point[0]-start.point[0])*t;
    const z=start.point[2]+(end.point[2]-start.point[2])*t;
    return [x,this.height(x,z)+8,z];
  }

  pins(now=performance.now()) {
    const position=this.position?[{name:this.example?'You':'',point:this.position,own:true}]:[];
    if(!this.example&&!this.historyBuddies)return [...position,...this.buddies];
    const {course,start}=this.historyBuddies||{course:this.demoCourse,start:this.demoStart};
    const elapsed=Math.max(0,now-start)/1000;
    const run=(lead,duration)=>Math.min(1,((elapsed+lead)%(duration+2.5))/duration);
    return [...position,{name:'Alex',point:this.onCourse(run(6,25),course)},
      {name:'Sam',point:this.onCourse(run(1,30),course)}].filter(pin=>pin.point);
  }

  draw(camera, width, height, now=performance.now()) {
    if (!this.ctx) return;
    const dpr = Math.min(devicePixelRatio, 1.75);
    const w = Math.round(width * dpr), h = Math.round(height * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const matrix = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).elements;
    const direction = camera.getWorldDirection(new THREE.Vector3());
    const project = ([x, y, z]) => [(matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12] + 1) * width / 2,
      (1 - (matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13])) * height / 2];
    const hidden = ([x, y, z]) => [24, 58, 115, 225, 445].some(distance =>
      this.height(x - distance * direction.x, z - distance * direction.z) > y - distance * direction.y);

    const signature=matrix.join(',')+':'+width+':'+height+':'+this.pointCount;
    if(this.routeKey!==signature){
      this.routeKey=signature;
      this.routes=this.segments.map(segment=>{
        const route=new Path2D();
        let connected=false;
        for(const point of segment||[]){
          if(!point||hidden(point)){
            connected=false;
            continue;
          }
          const [x,y]=project(point);
          if(connected)route.lineTo(x,y);
          else route.moveTo(x,y);
          connected=true;
        }
        return route;
      });
    }
    ctx.lineCap='round';
    ctx.lineJoin='round';
    const stroke=(route,alpha)=>{
      ctx.globalAlpha=alpha;
      ctx.strokeStyle='#fff';
      ctx.lineWidth=7;
      ctx.stroke(route);
      ctx.strokeStyle='#ea5611';
      ctx.lineWidth=4;
      ctx.stroke(route);
    };
    if(this.focusedSegments){
      this.routes.forEach((route,index)=>{if(!this.focusedSegments.has(index))stroke(route,.16)});
      this.routes.forEach((route,index)=>{if(this.focusedSegments.has(index))stroke(route,1)});
    }else{
      this.routes.forEach(route=>stroke(route,1));
    }
    ctx.globalAlpha=1;

    for(const [index,{name,point,own,safety}] of this.pins(now).entries()){
      const [x,y]=project(point);
      const phase=(now/1550+index*.22)%1;
      const color=own?'#0875d0':safety==='emergency'?'#d91932':safety==='hurt'?'#e35900':'#14834a';
      ctx.beginPath();
      ctx.arc(x,y,11+12*phase,0,2*Math.PI);
      ctx.globalAlpha=.38*(1-phase);
      ctx.fillStyle=color;
      ctx.fill();
      ctx.globalAlpha=1;
      ctx.beginPath();
      ctx.arc(x,y,8.2,0,2*Math.PI);
      ctx.fillStyle=color;
      ctx.fill();
      ctx.strokeStyle='#fff';
      ctx.lineWidth=3;
      ctx.stroke();
      if(name){
        ctx.font='750 13px system-ui,sans-serif';
        ctx.textBaseline='middle';
        ctx.strokeStyle='#fff';
        ctx.lineWidth=3.5;
        ctx.strokeText(name,x+12,y);
        ctx.fillStyle='#102d43';
        ctx.fillText(name,x+12,y);
      }
    }
  }
}
