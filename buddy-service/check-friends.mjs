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
const outsider=(await call("create",null,{name:"Unconnected test skier"},201)).token;
const invite=await call("invite",a,{name:"Buddy test friend"},201);
assert.equal((await call("preview",b,{code:invite.code})).inviter,"Buddy test host");
assert.equal((await call("accept",b,{code:invite.code})).members[0].name,"Buddy test host");
await call("accept",outsider,{code:invite.code},404);
let hostRoster=await call("status",a);
assert.equal(hostRoster.members[0].status,"accepted");
const generation=Date.now()/1000;
const location={latitude:36.13,longitude:-81.86,accuracy:8,time:generation};
for(const person of [a,b])await call("presence",person,{generation,active:true});
await call("location",a,{generation,location});
assert.equal((await call("status",b)).members[0].location,null);
await call("location",b,{generation,location});
assert.deepEqual((await call("status",a)).members[0].location,location);
assert.deepEqual((await call("status",b)).members[0].location,location);
assert.equal((await call("status",outsider)).members.length,0);
await call("presence",b,{generation:generation+1,active:false});
await call("location",b,{generation,location},409);
assert.equal((await call("status",a)).members[0].location,null);
await call("presence",b,{generation:generation+2,active:true});
await call("location",b,{generation:generation+2,location:{...location,time:generation+2}});
assert.equal((await call("status",a)).members[0].location.time,generation+2);
await call("remove",b,{id:(await call("status",b)).members[0].id});
assert.equal((await call("status",a)).members.length,0);
assert.equal((await call("status",b)).members.length,0);
await call("presence",a,{generation:generation+3,active:false});
await call("presence",b,{generation:generation+3,active:false});
const page=await fetch(new URL("/join",origin));
assert.equal(page.status,200);
assert.match(await page.text(),/Join in SlopeBuddy/);
console.log("Verified one-use invitation, persistent reciprocal friendship across sessions, sharing consent, recipient removal and link landing.");
