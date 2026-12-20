import assert from 'node:assert/strict';
const origin=process.argv[2];
assert.equal(origin,'https://slopebuddy-plus-preview.epioneer-6a2.workers.dev');
async function call(action,token,body,expected=200){
  const res=await fetch(origin+'/friends/'+action,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  assert.equal(res.status,expected,action);return res.json();
}
const a=(await call('create',null,{name:'Preview score check A'},201)).token,b=(await call('create',null,{name:'Preview score check B'},201)).token,c=(await call('create',null,{name:'Preview outsider'},201)).token;
const invite=await call('invite',a,{name:'B',direct:true},201);
assert.equal((await call('status',a)).plusCareer.invitations,1);
assert((await call('status',a)).plusCareer.socialEarned['first-invite']>0);
await call('accept',a,{code:invite.code},404); // scanning your own QR cannot consume it
const accepted=await call('accept',b,{code:invite.code});
assert(accepted.members.some(m=>m.name==='Preview score check A'&&m.status==='accepted'));
assert((await call('status',a)).members.some(m=>m.name==='Preview score check B'&&m.status==='accepted'));
await call('accept',c,{code:invite.code},404); // single-use QR
const ca=(await call('status',a)).plusCareer,cb=(await call('status',b)).plusCareer;
assert.equal(ca.outgoingAccepted,1);assert.equal(cb.incomingAccepted,1);
assert.equal(ca.connections,1);assert.equal(cb.connections,1);
assert.equal(ca.recentConnections.length,1);
assert(ca.socialEarned['invite-accepted']>0);assert(cb.socialEarned['accepted-invite']>0);
assert.equal((await call('status',c)).plusCareer.connections,0);
const duplicate=await call('invite',a,{name:'B again',direct:true},201);
await call('accept',b,{code:duplicate.code});
assert.equal((await call('status',a)).plusCareer.connections,1,'a repeat invitation does not make another buddy');

const roster=await call('status',a), group=crypto.randomUUID();
await call('session-start',a,{group,resort:'sugar',name:'Sugar Mountain Resort',recipients:[roster.members[0].id]});
await call('session-join',b,{group,resort:'sugar'});
const generation=Date.now()/1000,location={latitude:36.13,longitude:-81.86,accuracy:8,time:generation};
for(const t of [a,b])await call('presence',t,{generation,active:true,group});
const stats={runs:3,mi:1.2,ft:1800,recording:crypto.randomUUID()};
await call('location',a,{generation,location,stats});
assert.equal((await call('status',b)).sessionStats.length,0,'no scores without consent');
await call('stats-sharing',c,{group,active:true},403);
await call('stats-sharing',a,{group,active:true});
await call('location',a,{generation,location:{...location,time:generation+1},stats});
const rows=(await call('status',b)).sessionStats;
assert.equal(rows.length,1);assert.equal(rows[0].ft,1800);assert.equal(rows[0].runs,3);
assert.equal((await call('status',c)).sessionStats.length,0,'outsiders cannot read scores');
const challengePayload={group,kind:'team',metric:'runs',goal:10};
await call('plus-create-challenge',b,challengePayload,403);
await call('plus-create-challenge',c,challengePayload,403);
await call('plus-create-challenge',a,{...challengePayload,metric:'speed'},400);
const challenge=(await call('plus-create-challenge',a,challengePayload)).plusChallenge;
assert.equal(challenge.goal,10);
assert.equal((await call('status',b)).plusChallenge.id,challenge.id);
assert.equal((await call('status',c)).plusChallenge,null);
await call('plus-join-challenge',b,{group,id:challenge.id,team:'B'},403);
await call('plus-join-challenge',a,{group,id:challenge.id,team:'A'});
await call('stats-sharing',b,{group,active:true});
await call('location',b,{generation,location:{...location,time:generation+1},stats:{...stats,recording:crypto.randomUUID()}});
await call('plus-join-challenge',b,{group,id:challenge.id,team:'B'});
assert.equal((await call('status',a)).plusChallenge.entries.length,2);
await call('plus-save-result',c,{group},403);
const saved=await call('plus-save-result',a,{group});
assert.equal(saved.plusResults[0].recording,stats.recording);
assert.equal(saved.plusRecaps[0].rows.length,1);
assert.equal((await call('status',b)).plusRecaps.length,0,'recap requires own save');
assert.equal((await call('status',c)).plusRivals.length,0,'season stats private to current buddies');
await call('plus-save-result',b,{group});
assert.equal((await call('status',a)).plusRecaps[0].rows.length,2);
assert.equal((await call('status',a)).plusRivals.length,2);
await call('plus-save-result',a,{group});
assert.equal((await call('status',a)).plusResults.length,1,'repeated save cannot duplicate a recording');
await call('plus-delete-result',a,{id:stats.recording});
assert.equal((await call('status',b)).plusRecaps[0].rows.length,1,'withdrawal removes shared result');
await call('plus-delete-result',b,{id:'all'});
await call('location',a,{generation,location:{...location,time:generation+2},stats:{...stats,runs:10}});
assert.equal((await call('status',a)).plusCareer.challenges,1);
await call('location',a,{generation,location:{...location,time:generation+3},stats:{...stats,runs:10}});
assert.equal((await call('status',a)).plusCareer.challenges,1,'one permanent award per challenge');
assert.equal((await call('status',c)).plusCareer.challenges,0);
await call('plus-save-result',a,{group});
await call('plus-save-result',b,{group});
await call('plus-end-challenge',a,{group});
assert.equal((await call('status',b)).plusChallenge,null);
await call('stats-sharing',b,{group,active:false});

await call('stats-sharing',a,{group,active:false});
await call('location',a,{generation,location:{...location,time:generation+2},stats});
assert.equal((await call('status',b)).sessionStats.length,0,'opt-out rejects delayed scores');
await call('stats-sharing',a,{group,active:true});
await call('location',a,{generation,location:{...location,time:generation+3},stats});
await call('presence',a,{generation:generation+4,active:false});
assert.equal((await call('status',b)).sessionStats.length,0,'visibility off removes scores');
for(const t of [a,b])await call('session-end',t,{group});
assert.equal((await call('status',a)).plusCareer.wins,1);
assert.equal((await call('status',b)).plusCareer.wins,1,'ties share category wins');
assert.equal((await call('status',c)).plusCareer.wins,0);
await call('plus-delete-result',a,{id:'all'});
assert.equal((await call('status',a)).plusCareer.wins,1,'earned awards persist after recap withdrawal');
assert.equal((await call('status',a)).plusCareer.challenges,1);
console.log('Verified isolated live leaderboard: opt-in, membership, challenge roles, team entry, recap consent, archive deduplication, withdrawal, opt-out and visibility reset.');

// A first-time skier knows only the host. Accepted group membership gives
// roster/map visibility without silently creating permanent friendships.
const [host,newcomer,existing,outsider,pending]=await Promise.all(['Host','New skier','Existing skier','Outsider','Pending skier'].map(async name=>(await call('create',null,{name},201)).token));
for(const peer of [newcomer,existing,pending]){
  const invite=await call('invite',host,{name:'Peer',direct:true},201);
  await call('accept',peer,{code:invite.code});
}
const [hostRoster,newRoster,existingRoster,outsiderRoster,pendingRoster]=await Promise.all([host,newcomer,existing,outsider,pending].map(t=>call('status',t)));
const room=crypto.randomUUID();
await call('session-start',host,{group:room,resort:'sugar',name:'Sugar Mountain Resort',recipients:[newRoster.selfID,existingRoster.selfID,pendingRoster.selfID]});
await call('session-join',existing,{group:room,resort:'sugar'});
await call('session-join',newcomer,{group:room,resort:'sugar'});
let current=await call('status',newcomer);
assert.deepEqual(new Set(current.liveSessions.find(r=>r.id===room).participants.filter(p=>p.joined).map(p=>p.id)),new Set([hostRoster.selfID,newRoster.selfID,existingRoster.selfID]));
assert(!current.members.some(m=>m.id===existingRoster.selfID),'session membership is not friendship');
const now=Date.now()/1000;
for(const t of [host,newcomer,existing]){
  await call('presence',t,{generation:now,active:true,group:room});
  await call('location',t,{generation:now,location:{latitude:36.13,longitude:-81.86,accuracy:8,time:now}});
}
current=await call('status',newcomer);
assert(current.skiers.some(s=>s.id===existingRoster.selfID),'fresh session peer on map without friendship');
assert.equal((await call('status',outsider)).skiers.length,0);
assert.equal((await call('status',pending)).skiers.length,0);
await call('session-buddy-invite',outsider,{id:existingRoster.selfID,group:room},403);
await call('session-buddy-invite',newcomer,{id:pendingRoster.selfID,group:room},403);
await call('session-buddy-invite',newcomer,{id:newRoster.selfID,group:room},400);
const invited=await call('session-buddy-invite',newcomer,{id:existingRoster.selfID,group:room});
const direct=invited.sessionBuddyInvites.find(i=>i.direction==='outgoing');
assert.equal(direct.personID,existingRoster.selfID);
assert(!invited.members.some(m=>m.id===existingRoster.selfID));
const incoming=(await call('status',existing)).sessionBuddyInvites.find(i=>i.id===direct.id);
assert.equal(incoming.personID,newRoster.selfID);assert.equal(incoming.direction,'incoming');
assert.equal((await call('status',host)).sessionBuddyInvites.length,0,'direct invitation private to its parties');
assert.equal((await call('session-buddy-invite',newcomer,{id:existingRoster.selfID,group:room})).sessionBuddyInvites[0].id,direct.id);
await call('session-buddy-accept',outsider,{id:direct.id},403);
await call('session-buddy-accept',newcomer,{id:direct.id},403);
await call('session-buddy-cancel',existing,{id:direct.id},403);
const nowFriends=await call('session-buddy-accept',existing,{id:direct.id});
assert(nowFriends.members.some(m=>m.id===newRoster.selfID&&m.status==='accepted'));
assert(nowFriends.liveSessions.some(r=>r.id===room&&r.joined),'acceptance does not move or end session');
current=await call('status',newcomer);
assert(current.members.some(m=>m.id===existingRoster.selfID&&m.status==='accepted'));
assert.equal(current.sessionBuddyInvites.length,0);
assert.equal(current.plusCareer.outgoingAccepted,1);
assert.equal(nowFriends.plusCareer.incomingAccepted,2);
await call('session-buddy-accept',existing,{id:direct.id},404);
// Decline and cancel leave participants in the original group; new invites
// require co-membership but an already authorized invite can outlive the session.
await call('session-join',pending,{group:room,resort:'sugar'});
let other=(await call('session-buddy-invite',newcomer,{id:pendingRoster.selfID,group:room})).sessionBuddyInvites[0];
await call('session-buddy-cancel',newcomer,{id:other.id});
other=(await call('session-buddy-invite',newcomer,{id:pendingRoster.selfID,group:room})).sessionBuddyInvites[0];
await call('session-buddy-decline',pending,{id:other.id});
assert.equal((await call('status',newcomer)).sessionBuddyInvites.length,0);
await call('session-buddy-invite',newcomer,{id:pendingRoster.selfID,group:room},409);
const last=(await call('session-buddy-invite',existing,{id:pendingRoster.selfID,group:room})).sessionBuddyInvites[0];
await call('session-end',existing,{group:room});
await call('session-buddy-invite',existing,{id:pendingRoster.selfID,group:room},403);
assert((await call('session-buddy-accept',pending,{id:last.id})).members.some(m=>m.id===existingRoster.selfID));
console.log('Session discovery and direct buddy invitations passed: non-friend roster/map, pending/outsider isolation, explicit acceptance, repeat protection, decline/cancel, and unchanged session membership.');
