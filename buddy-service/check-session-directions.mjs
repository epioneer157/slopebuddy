import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const { BuddySessions } = await import(process.argv[2] ? pathToFileURL(resolve(process.argv[2])) : "./sessions.mjs");
const db = new DatabaseSync(":memory:");
// Cloudflare storage executes writes immediately, even without reading the cursor.
const sql = {exec(query,...args) {
  const statement = db.prepare(query);
  const rows = statement.columns().length ? statement.all(...args) : (statement.run(...args), []);
  return {toArray: () => rows};
}};
const storage = {sql, transactionSync(fn) {
  db.exec("BEGIN");
  try { const result=fn(); db.exec("COMMIT"); return result; }
  catch(error) { db.exec("ROLLBACK"); throw error; }
}};
db.exec(`
  CREATE TABLE friends(a TEXT,b TEXT,PRIMARY KEY(a,b));
  CREATE TABLE locations(id TEXT PRIMARY KEY,time REAL);
  CREATE TABLE location_metrics(id TEXT PRIMARY KEY,time REAL);
  CREATE TABLE active_groups(id TEXT PRIMARY KEY,host TEXT);
  CREATE TABLE ski_safety(id TEXT PRIMARY KEY,host TEXT);
`);
const service = new BuddySessions(storage);
const id = () => crypto.randomUUID();
const [tom,amy,jim,dave,tricia,outsider] = Array.from({length:6},id);
const group=id(), provisional=id(), established=id(), remote=id();
for (const [a,b] of [[tom,amy],[tom,dave],[jim,amy],[jim,tricia],[jim,dave]]) {
  sql.exec("INSERT INTO friends VALUES (?,?)",...[a,b].sort());
}
const start=(who,room,recipients,resort="sugar",directionAware=true)=>service.start(who,{group:room,resort,name:resort,recipients,directionAware});
const join=(who,room,previousGroup,resort="sugar",directionAware=true)=>service.join(who,{group:room,resort,previousGroup,directionAware});
const members=room=>service.rows("SELECT id FROM buddy_session_members WHERE session=? AND accepted=1",room).map(row=>row.id).sort();
const expect=(room,...people)=>assert.deepEqual(members(room),people.sort());

assert.equal(start(tom,group,[amy]),200);
assert.equal(join(amy,group),200);
assert.equal(service.invite(tom,{group,recipients:[dave]}),200);
assert.equal(join(dave,group),200);
expect(group,tom,amy,dave);
assert.equal(start(jim,provisional,[amy,tricia]),200);
// An unaccepted invite cannot enable visibility or be accepted by a stranger.
assert.equal(service.canJoin(amy,provisional),false);
assert.equal(join(outsider,provisional),403);
assert.equal(join(amy,provisional,group,"beech"),403);
sql.exec("INSERT INTO active_groups VALUES (?,?)",jim,provisional);
sql.exec("INSERT INTO locations VALUES (?,?)",jim,Date.now()/1000);
// Reverse direction: Amy accepts Jim's invite without leaving Tom.
assert.equal(join(amy,provisional,group),200);
expect(group,tom,amy,dave,jim);
assert.equal(service.active(provisional),undefined);
assert.equal(service.canJoin(jim,group),true);
assert.equal(service.canJoin(tricia,group),false);
assert.equal(service.rows("SELECT inviter FROM buddy_session_members WHERE session=? AND id=?",group,tricia)[0].inviter,jim);
assert.equal(service.rows("SELECT id FROM locations WHERE id=?",jim).length,0);
assert.equal(service.rows("SELECT id FROM active_groups WHERE id=?",jim).length,0);
// Duplicate delivery cannot switch membership or re-open the old room.
assert.equal(join(amy,provisional,group),403);
expect(group,tom,amy,dave,jim);
assert.equal(join(tricia,group),200);
expect(group,tom,amy,dave,jim,tricia);

// Two established rooms: the accepting person switches; no group merge.
assert.equal(service.end(jim,group),200);
assert.equal(service.end(tricia,group),200);
assert.equal(start(jim,established,[tricia]),200);
assert.equal(join(tricia,established),200);
assert.equal(service.invite(jim,{group:established,recipients:[amy]}),200);
assert.equal(join(amy,established,group),200);
expect(group,tom,dave);
expect(established,jim,tricia,amy);

// A different resort remains a distinct session (no automatic relocation).
assert.equal(service.end(jim,established),200);
assert.equal(start(jim,remote,[amy],"beech"),200);
assert.equal(join(amy,remote,established,"beech"),200);
expect(established,tricia);
expect(remote,jim,amy);

// A missing/stale client previousGroup is resolved from server membership.
assert.equal(service.end(dave,group),200);
const draft=id();
assert.equal(start(dave,draft,[jim],"beech"),200);
assert.equal(join(jim,draft,undefined,"beech"),200);
expect(remote,jim,amy,dave);
assert.equal(service.active(draft),undefined);
// Older clients must never receive a room redirect they cannot follow.
assert.equal(service.end(dave,remote),200);
const legacy=id();
assert.equal(start(dave,legacy,[jim],"beech",false),200);
assert.equal(join(jim,legacy,remote,"beech"),200);
expect(remote,amy);
expect(legacy,dave,jim);
assert.equal(service.end(amy,remote),200);
const modern=id();
assert.equal(start(amy,modern,[jim],"beech"),200);
assert.equal(join(jim,modern,legacy,"beech",false),200);
expect(legacy,dave);
expect(modern,amy,jim);
console.log("Passed both invitation directions, pending invites, privacy, duplicates, established group switching, resort isolation and missing client state.");

// Removing a friend from a shared room must preserve the caller's session and others.
sql.exec("INSERT INTO active_groups VALUES (?,?)",jim,modern);
sql.exec("INSERT INTO locations VALUES (?,?)",jim,Date.now()/1000);
storage.transactionSync(()=>service.removeFriend(amy,jim));
expect(modern,amy);
assert.equal(service.canJoin(jim,modern),false);
assert.equal(service.active(modern).id,modern);
assert.equal(service.rows("SELECT id FROM locations WHERE id=?",jim).length,0);
expect(legacy,dave);
console.log("Verified friend removal clears only shared-room membership and GPS.");


// Explicit new room replaces prior active membership without ending the other
// members' room. Simulate a second legacy membership, then verify acceptance
// clears every pre-existing membership rather than only one stale client room.
const fresh=id();
sql.exec("INSERT INTO active_groups VALUES (?,?)",amy,modern);
sql.exec("INSERT INTO locations VALUES (?,?)",amy,Date.now()/1000);
assert.equal(start(amy,fresh,[tom],"sugar"),200);
expect(fresh,amy);
assert.equal(service.canJoin(amy,modern),false);
assert.equal(service.rows("SELECT id FROM locations WHERE id=?",amy).length,0);
assert.equal(service.rows("SELECT id FROM active_groups WHERE id=?",amy).length,0);
// Insert a duplicate membership as if saved by an older client.
sql.exec("INSERT INTO buddy_session_members (session,id,accepted) VALUES (?,?,1)",legacy,amy);
assert.equal(service.canJoin(amy,legacy),true);
const target=id();
assert.equal(start(jim,target,[amy],"beech"),200);
assert.equal(join(amy,target,fresh,"beech",false),200);
expect(target,jim,amy);
assert.equal(service.canJoin(amy,fresh),false);
assert.equal(service.canJoin(amy,legacy),false);
expect(legacy,dave);
assert.equal(service.joinedRooms(amy,target).length,0);
console.log("Verified explicit new sessions and acceptance leave all previous rooms without ending other members' sessions.");

 
// Verify the one-hour expiry boundary using a fixed server clock, including
// accepted members, permanent buddies, and a fresh resend after expiration.
const realNow = Date.now;
try {
  const timestamp = realNow();
  Date.now = () => timestamp;
  const expiryRoom = id();
  assert.equal(start(tom,expiryRoom,[amy,dave]),200);
  assert.equal(join(amy,expiryRoom),200);
  const friendsBefore=service.rows("SELECT * FROM friends ORDER BY a,b");
  Date.now = () => timestamp + 3599999;
  service.expireInvites();
  assert.equal(service.rows("SELECT id FROM buddy_session_members WHERE session=? AND id=?",expiryRoom,dave).length,1);
  Date.now = () => timestamp + 3600000;
  assert.equal(join(dave,expiryRoom),403);
  assert.equal(service.rows("SELECT id FROM buddy_session_members WHERE session=? AND id=?",expiryRoom,dave).length,0);
  expect(expiryRoom,tom,amy);
  assert.deepEqual(service.rows("SELECT * FROM friends ORDER BY a,b"),friendsBefore);
  assert.equal(service.invite(tom,{group:expiryRoom,recipients:[dave]}),200);
  assert.equal(join(dave,expiryRoom),200);
  expect(expiryRoom,tom,amy,dave);

  // A scheduled sweep also deletes pending invitations without an acceptance
  // request; accepted members and buddy connections remain unchanged.
  const sweepRoom=id();
  assert.equal(start(dave,sweepRoom,[jim]),200);
  Date.now = () => timestamp + 7200000;
  service.expireInvites();
  assert.equal(service.rows("SELECT id FROM buddy_session_members WHERE session=? AND accepted=0",sweepRoom).length,0);
  expect(sweepRoom,dave);
  expect(expiryRoom,tom,amy);
  assert.deepEqual(service.rows("SELECT * FROM friends ORDER BY a,b"),friendsBefore);
} finally { Date.now = realNow; }
console.log("Verified one-hour session invite expiry, stale acceptance rejection, resend and permanent friendship preservation.");
