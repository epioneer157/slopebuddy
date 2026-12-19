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
await call("profile",a,{name:"Buddy test host",avatar});
const invite=await call("invite",a,{name:"Pending nickname"},201);
const preview=await call("preview",b,{code:invite.code});
assert.equal(preview.inviter,"Buddy test host");
assert.equal(preview.inviterAvatar,avatar);
await call("preview",a,{code:invite.code},404);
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
await call("preview",outsider,{code:invite.code},404);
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
assert.equal((await call("status",b)).skiers.length,1);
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
const foundReceipt=(await call("status",b)).receipt;
assert.equal(foundReceipt.incident,emergency.incident);
assert.equal(foundReceipt.name,"Buddy test host");
assert.equal(foundReceipt.id,(await call("status",a)).selfID);
assert.equal((await call("dismiss",b,{incident:emergency.incident})).receipt,null);
assert.equal((await call("safety",b,{status:"ok"})).safety,"ok");
assert.equal((await friend()).incident,null);
await call("found",a,{id:friendID,incident:emergency.incident},409);
await call("session-share",a,{},404);
await call("session-shared",b,undefined,405);
// Hide GPS without leaving, alert the entire group, then restore the dot.
await call("presence",b,{generation:generation+3,active:false});
const hidden=await call("status",b);
assert(hidden.liveSessions.some(room=>room.id===group&&room.joined));
assert(hidden.skiers.some(person=>person.id!==(hidden.selfID)));
assert(!(await call("status",a)).skiers.some(person=>person.id===friendID));
await call("safety",b,{group,status:"hurt"});
assert.equal((await call("status",a)).liveSessions.find(room=>room.id===group)
  .participants.find(person=>person.id===friendID).safety,"hurt");
for(const viewer of [a,c]){
  const alerts=(await call("status",viewer)).safetyAlerts;
  assert(alerts.some(alert=>alert.id===friendID&&alert.status==="hurt"));
  assert(alerts.every(alert=>!Object.hasOwn(alert,"location")));
}
assert.deepEqual((await call("status",outsider)).safetyAlerts,[]);
const hiddenIncident=(await call("status",a)).liveSessions.find(room=>room.id===group)
  .participants.find(person=>person.id===friendID).incident;
assert(hiddenIncident);
await call("found",outsider,{group,id:friendID,incident:hiddenIncident},409);
await call("found",c,{group,id:friendID,incident:hiddenIncident});
assert.equal((await call("status",b)).receipt?.name,"Second test friend");
await call("safety",b,{group,status:"emergency"});
await call("presence",b,{generation:generation+4,active:true,group});
await call("location",b,{generation:generation+4,location});
assert.equal((await friend()).safety,"emergency");
await call("safety",b,{group,status:"ok"});
assert.equal((await friend()).safety,"ok");
assert((await call("status",a)).safetyAlerts.some(alert=>alert.id===friendID&&alert.status==="emergency"));
const nextGroup=crypto.randomUUID();
const ownID=(await call("status",a)).selfID;
await call("session-start",c,{group:nextGroup,resort:"sugar",name:"Sugar Mountain Resort",recipients:[ownID]});
// Explicitly starting a new session must atomically clear older membership and GPS.
assert.deepEqual((await call("status",c)).liveSessions.filter(room=>room.joined).map(room=>room.id),[nextGroup]);
const cID=(await call("status",c)).selfID;
assert(!(await call("status",b)).skiers.some(person=>person.id===cID));
await call("location",c,{generation,location},409);
const incoming=(await call("status",a)).liveSessions.find(room=>room.id===nextGroup);
assert.equal(incoming.inviterID,(await call("status",c)).selfID);
await call("session-join",a,{group:nextGroup,resort:"beech",previousGroup:group},403);
assert((await call("status",a)).liveSessions.some(room=>room.id===group&&room.joined));
const switched=await call("session-join",a,{group:nextGroup,resort:"sugar",previousGroup:group});
assert(switched.liveSessions.some(room=>room.id===nextGroup&&room.joined));
assert(!switched.liveSessions.some(room=>room.id===group));
await call("location",a,{generation,location},409);
await call("session-end",a,{group:nextGroup});
await call("session-end",c,{group:nextGroup});
assert.equal((await call("status",a)).liveSessions.length,0);
assert.equal((await call("status",c)).liveSessions.length,0);
// The remaining skier stays in the original session; C cannot see their GPS.
assert.equal((await call("status",c)).skiers.length,0);
assert((await call("status",b)).liveSessions.some(room=>room.id===group&&room.joined));
await call("session-end",b,{group});
await call("session-end",c,{group});
assert.equal((await call("status",c)).liveSessions.length,0);
await call("location",c,{generation,location},409);
// A skier can send a batch after starting solo, then add another buddy.
const lateGroup=crypto.randomUUID();
const firstBuddy=(await acceptedFriend()).id;
const secondBuddy=recipients.find(id=>id!==firstBuddy);
const yard="marshall-hill";
await call("resort-presence",a,{resort:yard});
await call("resort-presence",b,{resort:yard});
await call("resort-presence",c,{resort:"beech"});
await call("resort-presence",outsider,{resort:yard});
assert.deepEqual((await call("status",a)).nearby,[firstBuddy]);
assert.deepEqual((await call("status",outsider)).nearby,[]);
await call("resort-presence",c,{resort:yard});
assert.deepEqual(new Set((await call("status",a)).nearby),new Set(recipients));
assert.equal((await call("status",a)).skiers.length,0);
await call("session-start",a,{group:lateGroup,resort:yard,name:"Marshall Hills",recipients:[firstBuddy]});
await call("session-invite",b,{group:lateGroup,recipients:[(await call("status",a)).selfID]},403);
await call("session-invite",a,{group:lateGroup,recipients:[secondBuddy]});
await call("session-invite",a,{group:lateGroup,recipients:[secondBuddy]});
let lateRoom=(await call("status",b)).liveSessions.find(room=>room.id===lateGroup);
assert.equal(lateRoom.joined,false);
assert(Number.isFinite(lateRoom.invitedAt));
await call("session-invite",a,{group:lateGroup,recipients:[firstBuddy]});
assert.equal((await call("status",b)).liveSessions.find(room=>room.id===lateGroup).invitedAt,lateRoom.invitedAt);
assert.deepEqual(lateRoom.participants.map(person=>person.id),[firstBuddy]);
await call("session-remove",b,{group:lateGroup,id:secondBuddy},403);
await call("session-join",b,{group:lateGroup,resort:yard});
lateRoom=(await call("status",b)).liveSessions.find(room=>room.id===lateGroup);
assert.equal(lateRoom.participants.find(person=>person.id===firstBuddy).joined,true);
assert.equal(lateRoom.participants.find(person=>person.id===firstBuddy).atResort,true);
assert(lateRoom.participants.some(person=>person.id===secondBuddy));
const laterGeneration=generation+10;
await call("presence",b,{generation:laterGeneration,active:true,group:lateGroup});
await call("location",b,{generation:laterGeneration,location});
await call("session-remove",a,{group:lateGroup,id:firstBuddy},403);
await call("session-end",a,{group:lateGroup});
assert.equal((await call("status",a)).liveSessions.length,0);
assert.equal((await call("status",b)).liveSessions[0].joined,true);
const third=(await call("invite",b,{name:"Another buddy"},201)).code;
const thirdBuddy=(await call("accept",outsider,{code:third})).selfID;
await call("session-invite",b,{group:lateGroup,recipients:[thirdBuddy]});
assert.equal((await call("status",outsider)).liveSessions[0].inviter,"Buddy test friend");
await call("session-join",outsider,{group:lateGroup,resort:yard});
await call("session-join",c,{group:lateGroup,resort:yard});
await call("session-remove",b,{group:lateGroup,id:firstBuddy});
assert.equal((await call("status",b)).liveSessions.length,0);
await call("location",b,{generation:laterGeneration,location},409);
await call("session-end",c,{group:lateGroup});
assert.equal((await call("status",c)).liveSessions.length,0);
assert.equal((await call("status",outsider)).liveSessions[0].participants.length,1);
await call("session-end",outsider,{group:lateGroup});
assert.equal((await call("status",outsider)).liveSessions.length,0);
// Both invitation directions must preserve the established room.
const directionRoom=crypto.randomUUID(), soloRoom=crypto.randomUUID();
await call("session-start",a,{group:directionRoom,resort:"sugar",name:"Sugar Mountain Resort",recipients:[firstBuddy],directionAware:true});
await call("session-join",b,{group:directionRoom,resort:"sugar"});
await call("session-start",c,{group:soloRoom,resort:"sugar",name:"Sugar Mountain Resort",recipients:[ownID],directionAware:true});
const preserved=await call("session-join",a,{group:soloRoom,resort:"sugar",previousGroup:directionRoom,directionAware:true});
assert.deepEqual(preserved.liveSessions.filter(room=>room.joined).map(room=>room.id),[directionRoom]);
for(const skier of [a,b,c]){
  const rooms=(await call("status",skier)).liveSessions.filter(room=>room.joined);
  assert.deepEqual(rooms.map(room=>room.id),[directionRoom]);
  assert.equal(rooms[0].participants.filter(person=>person.joined).length,3);
}
await call("session-join",a,{group:soloRoom,resort:"sugar",previousGroup:directionRoom,directionAware:true},403);
await call("remove",b,{id:ownID});
assert.equal((await call("status",a)).liveSessions.some(room=>room.id===directionRoom&&room.joined),false);
assert.equal((await call("status",b)).liveSessions.find(room=>room.id===directionRoom).participants.filter(person=>person.joined).length,2);
for(const skier of [b,c])await call("session-end",skier,{group:directionRoom});
await call("remove",b,{id:thirdBuddy});
for(const skier of [a,b,c,outsider])await call("resort-presence",skier,{});
assert.deepEqual((await call("status",a)).nearby,[]);
assert.equal((await call("status",a)).members.length,1);
assert.equal((await call("status",b)).members.length,0);
await call("presence",a,{generation:generation+3,active:false});
await call("presence",b,{generation:generation+3,active:false});
await call("presence",c,{generation:generation+3,active:false});
const page=await fetch(new URL("/join",origin));
assert.equal(page.status,200);
assert.match(await page.text(),/Join in SlopeBuddy/);
console.log("Verified one-use invitation, persistent reciprocal friendship across sessions, sharing consent, recipient removal, live speed and elevation, safety status, acknowledgment delivery, link landing, same-resort presence, participant invitations, and sessions continuing after the original inviter leaves.");

