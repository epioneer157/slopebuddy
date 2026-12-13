import assert from "node:assert/strict";

const origin = process.argv[2];
if (!origin) throw new Error("Pass the Worker origin");

async function call(action, token, body, expected=200) {
  const response=await fetch(new URL("/friends/"+action,origin),{
    method:body===undefined?"GET":"POST",
    headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
    body:body===undefined?undefined:JSON.stringify(body),
  });
  assert.equal(response.status,expected,action);
  return response.json();
}

const a=(await call("create",null,{name:"Buddy test host"},201)).token;
const b=(await call("create",null,{name:"Buddy test friend"},201)).token;
const c=(await call("create",null,{name:"Second test friend"},201)).token;
const outsider=(await call("create",null,{name:"Unconnected test skier"},201)).token;
const avatar="data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2Q==";
const replacement="data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2Q==";
const invite=await call("invite",a,{name:"Pending nickname"},201);
assert.equal((await call("preview",b,{code:invite.code})).inviter,"Buddy test host");
await call("accept",b,{code:invite.code,name:"Buddy test friend",avatar:"data:image/svg+xml,..."},400);
assert.equal((await call("accept",b,{code:invite.code,name:"Buddy test friend",avatar})).members[0].name,"Buddy test host");
const acceptedFriend=async()=>(await call("status",a)).members.find(member=>member.name==="Buddy test friend");
assert.equal((await acceptedFriend()).avatar,avatar);
await call("profile",b,{name:"Buddy test friend",avatar:replacement});
assert.equal((await acceptedFriend()).avatar,replacement);
await call("profile",b,{name:"Buddy test friend"});
assert.equal((await acceptedFriend()).avatar,replacement);
await call("profile",b,{name:"Buddy test friend",avatar:""});
assert.equal((await acceptedFriend()).avatar,null);
await call("accept",outsider,{code:invite.code},404);
const second=await call("invite",a,{name:"Second test friend"},201);
await call("accept",c,{code:second.code});
let hostRoster=await call("status",a);
assert.equal(hostRoster.members[0].status,"accepted");
const photo="https://scontent.xx.fbcdn.net/v/sample-avatar.jpg";
await call("profile",b,{name:"Buddy test friend",facebookPhoto:photo});
assert.equal((await call("status",a)).members.find(member=>member.name==="Buddy test friend").facebookPhoto,photo);
assert.equal((await call("status",outsider)).facebookPhoto,undefined);
await call("profile",b,{name:"Buddy test friend",facebookPhoto:"https://example.com/photo.jpg"},400);
await call("profile",b,{name:"Buddy test friend",facebookPhoto:""});
assert.equal((await call("status",a)).members.find(member=>member.name==="Buddy test friend").facebookPhoto,null);
const group=crypto.randomUUID();
const recipients=hostRoster.members.filter(member=>member.status==="accepted").map(member=>member.id);
await call("session-start",a,{group,resort:"sugar",name:"Sugar Mountain Resort",recipients});
assert.equal((await call("status",b)).liveSessions[0].joined,false);
assert.equal((await call("status",outsider)).liveSessions.length,0);
await call("presence",b,{generation:Date.now()/1000,active:true,group},403);
await call("session-join",outsider,{group,resort:"sugar"},403);
await call("session-join",b,{group,resort:"beech"},403);
await call("session-join",b,{group,resort:"sugar"});
await call("session-join",c,{group,resort:"sugar"});
const generation=Date.now()/1000;
const location={latitude:36.13,longitude:-81.86,accuracy:8,time:generation};
for(const person of [a,b,c])await call("presence",person,{generation,active:true,group});
await call("location",a,{generation,location});
assert.equal((await call("status",b)).skiers.length,0);
await call("location",b,{generation,location});
await call("location",c,{generation,location});
for(const skier of [a,b,c]){
  const skiers=(await call("status",skier)).skiers;
  assert.equal(skiers.length,2);
  assert(skiers.every(({location:point})=>point.latitude===location.latitude));
}
assert.equal((await call("status",outsider)).members.length,0);
await call("presence",b,{generation:generation+1,active:false});
await call("location",b,{generation,location},409);
assert.deepEqual((await call("status",a)).skiers.map(person=>person.name),["Second test friend"]);
await call("presence",b,{generation:generation+2,active:true,group});
// A stationary skier may reuse the same still-current fix after restarting.
await call("location",b,{generation:generation+2,location});
await call("presence",b,{generation:generation+1,active:false}); // delayed stop must not hide the new share
assert.equal((await call("status",a)).skiers.find(person=>person.name==="Buddy test friend").location.time,generation);
assert.equal((await call("safety",b,{status:"ok"})).safety,"ok");
const friendID=(await call("status",a)).skiers.find(person=>person.name==="Buddy test friend").id;
await call("location",b,{generation:generation+2,location:{...location,time:generation+3,speed:11.8,elevation:1401}});
await call("location",b,{generation:generation+2,location:{...location,time:generation+2,speed:15,elevation:1300}});
const friend=async()=>(await call("status",a)).skiers.find(person=>person.id===friendID);
assert.equal((await friend()).location.speed,11.8);
assert.equal((await friend()).location.elevation,1401);
assert.equal((await friend()).safety,"ok");
assert.equal((await call("safety",b,{status:"hurt"})).safety,"hurt");
const hurt=await friend();
assert.equal(hurt.safety,"hurt");
assert.equal((await call("safety",b,{status:"emergency"})).safety,"emergency");
const emergency=await friend();
assert.notEqual(emergency.incident,hurt.incident);
await call("found",outsider,{id:friendID,incident:emergency.incident},409);
await call("found",a,{id:friendID,incident:hurt.incident},409);
await call("found",a,{id:friendID,incident:emergency.incident});
await call("found",c,{id:friendID,incident:emergency.incident},409);
assert.equal((await friend()).foundBy,"Buddy test host");
assert.equal((await call("status",a)).receipt,null);
assert.deepEqual((await call("status",b)).receipt,{incident:emergency.incident,name:"Buddy test host"});
assert.equal((await call("dismiss",b,{incident:emergency.incident})).receipt,null);
assert.equal((await call("safety",b,{status:"ok"})).safety,"ok");
assert.equal((await friend()).incident,null);
await call("found",a,{id:friendID,incident:emergency.incident},409);
const summary={id:crypto.randomUUID(),resort:"Sugar Mountain Resort",startedAt:generation-300,
  endedAt:generation,mi:0.87,ft:565,top:27,sec:300,runs:2,buddySession:group};
await call("session-share",a,{summary,recipients:[friendID]});
const [shared]=(await call("session-shared",b)).sessions;
assert.equal(shared.buddy,"Buddy test host");
assert.equal(shared.buddySession,group);
assert.equal(shared.mi,0.87);
assert.equal((await call("session-shared",outsider)).sessions.length,0);
assert.equal((await call("session-shared",c)).sessions.length,0);
await call("session-end",a,{group});
assert.equal((await call("status",c)).liveSessions.length,0);
assert.equal((await call("status",c)).skiers.length,0);
await call("location",c,{generation,location},409);
await call("remove",b,{id:(await call("status",b)).members[0].id});
assert.equal((await call("status",a)).members.length,1);
assert.equal((await call("status",b)).members.length,0);
assert.equal((await call("session-shared",b)).sessions.length,0);
await call("presence",a,{generation:generation+3,active:false});
await call("presence",b,{generation:generation+3,active:false});
await call("presence",c,{generation:generation+3,active:false});
const page=await fetch(new URL("/join",origin));
assert.equal(page.status,200);
assert.match(await page.text(),/Join in SlopeBuddy/);
console.log("Verified one-use invitation, persistent reciprocal friendship across sessions, sharing consent, recipient removal, live speed and elevation, safety status, acknowledgment delivery and link landing.");
