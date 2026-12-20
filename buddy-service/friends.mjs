import { Headshots } from "./headshots.mjs";
import { BuddySessions } from "./sessions.mjs";
import { BuddyPush, pushConfigured } from "./push.mjs";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const secret = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?:\.[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})?$/i;
const json = (body, status = 200) => Response.json(body, {status, headers: {"Cache-Control":"no-store"}});
const fail = status => json({error:status}, status);
const newSecret = () => crypto.randomUUID()+"."+crypto.randomUUID();
const hash = async input => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(input))),byte=>byte.toString(16).padStart(2,"0")).join("");
const nameOf = value => typeof value === "string" ? value.trim().slice(0,40) : "";
const facebookPhoto = value => {
  if(typeof value!=="string"||value.length>1500)return null;
  try {
    const url=new URL(value),host=url.hostname;
    return url.protocol==="https:"&&!url.username&&!url.password&&!url.port&&
      (host==="fbcdn.net"||host.endsWith(".fbcdn.net")||host==="scontent.xx.fbcdn.net")?url.href:null;
  } catch { return null; }
};
const avatarOf = value => typeof value==="string"&&value.length<=24000&&
  /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(value)?value:null;
function profileOf(body) {
  const name=nameOf(body.name),facebook=facebookPhoto(body.facebookPhoto),avatar=avatarOf(body.avatar);
  if(!name||(body.facebookPhoto&&!facebook)||(body.avatar&&!avatar))return null;
  return {name,facebook,avatar:body.avatar===undefined?undefined:avatar};
}
const now = () => Date.now()/1000;
const ttl = 300;
const liveFix = 90;
const receiptTTL = 12*3600;
const safetyAlertTTL = 300;
const metric = (value,min,max) => Number.isFinite(value)&&value>=min&&value<=max?value:null;

export class SkiFriends {
  constructor(state, env = {}) {
    this.storage=state.storage;
    this.headshots=new Headshots(state.storage,env);
    this.sql=state.storage.sql;
    this.sessions=new BuddySessions(state.storage);
    this.push=new BuddyPush(state,env);
    this.pushAvailable=pushConfigured(env);
    this.plus=env.SLOPE_PLUS_PREVIEW==="1";
    this.sql.exec("CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY, token TEXT UNIQUE, name TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS profile_photos(id TEXT PRIMARY KEY, url TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS profile_avatars(id TEXT PRIMARY KEY, image TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS invites(id TEXT PRIMARY KEY, token TEXT UNIQUE, sender TEXT, name TEXT, expires REAL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS friends(a TEXT,b TEXT,PRIMARY KEY(a,b))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS locations(id TEXT PRIMARY KEY,latitude REAL,longitude REAL,time REAL,accuracy REAL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS presence(id TEXT PRIMARY KEY, generation REAL, active INTEGER)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS ski_groups(host TEXT, guest TEXT, PRIMARY KEY(host,guest))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS active_groups(id TEXT PRIMARY KEY, host TEXT)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS session_scores(id TEXT PRIMARY KEY,host TEXT,enabled INTEGER,time REAL,runs INTEGER,mi REAL,ft REAL)");
    if(this.plus){
      if(!this.rows("PRAGMA table_info(session_scores)").some(c=>c.name==="recording"))this.sql.exec("ALTER TABLE session_scores ADD COLUMN recording TEXT");
      this.sql.exec("CREATE TABLE IF NOT EXISTS plus_challenges(room TEXT PRIMARY KEY,id TEXT NOT NULL,metric TEXT NOT NULL,goal REAL NOT NULL,kind TEXT NOT NULL,created REAL NOT NULL)");
      this.sql.exec("CREATE TABLE IF NOT EXISTS plus_entries(challenge TEXT,id TEXT,team TEXT,PRIMARY KEY(challenge,id))");
      this.sql.exec("CREATE TABLE IF NOT EXISTS plus_results(id TEXT,recording TEXT,room TEXT,resort TEXT,time REAL,runs INTEGER,mi REAL,ft REAL,PRIMARY KEY(id,recording))");
      this.sql.exec("CREATE INDEX IF NOT EXISTS plus_results_room ON plus_results(room)");
      this.sql.exec("CREATE INDEX IF NOT EXISTS plus_results_time ON plus_results(time)");
      // Private career achievements contain only an owner ID, event ID and earned time.
      this.sql.exec("CREATE TABLE IF NOT EXISTS plus_career_awards(id TEXT,kind TEXT,event TEXT,time REAL,PRIMARY KEY(id,kind,event))");
      this.sql.exec("CREATE TABLE IF NOT EXISTS plus_final_rooms(room TEXT PRIMARY KEY,time REAL)");
      this.sql.exec("CREATE INDEX IF NOT EXISTS plus_career_owner ON plus_career_awards(id,kind,time)");
      this.sql.exec("CREATE TABLE IF NOT EXISTS session_buddy_invites(id TEXT PRIMARY KEY,sender TEXT NOT NULL,recipient TEXT NOT NULL,created REAL NOT NULL,expires REAL NOT NULL,state TEXT NOT NULL,UNIQUE(sender,recipient))");
      this.sql.exec("CREATE INDEX IF NOT EXISTS session_buddy_invites_recipient ON session_buddy_invites(recipient,state,expires)");

    }
    this.sql.exec("CREATE TABLE IF NOT EXISTS location_metrics(id TEXT PRIMARY KEY,time REAL,speed REAL,elevation REAL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS ski_safety(id TEXT PRIMARY KEY,host TEXT,status TEXT,incident TEXT,time REAL,found_by TEXT,found_at REAL,dismissed INTEGER DEFAULT 0)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS buddy_safety_alerts(incident TEXT PRIMARY KEY, host TEXT, id TEXT, status TEXT, time REAL)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS buddy_safety_alerts_room ON buddy_safety_alerts(host,time)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS buddy_found_profiles(incident TEXT PRIMARY KEY, id TEXT NOT NULL)");
  }

  rows(query,...params) { return this.sql.exec(query,...params).toArray(); }

  async fetch(request) {
    const path=new URL(request.url).pathname;
    // Only the Worker scheduled handler can reach this internal route.
    if(path==="/internal/session-invite-cleanup"&&request.method==="POST"){
      this.sessions.expireInvites();
      return new Response(null,{status:204});
    }
    if(path==="/health/sessions"&&request.method==="GET")
      return json({sessionSharing:true,savedSessionSharing:false,headshotDeliveryIDs:true,headshotTransport:"manual",
        resortInvites:true,guestDeparture:true,equalSessionMembers:true,inviteCooldownSeconds:60,switchSessions:true,avatarDeletion:true,buddyVisibility:true,sessionProfiles:true,sessionAssistance:true,directionAwareInvites:true});
    const action=path.split("/")[2];
    if(request.method!==(action==="status"||action==="headshots"?"GET":"POST"))return fail(405);
    let body={};
    if(request.method==="POST"){
      const bytes=await request.text();
      if(bytes.length>(action==="headshot-redeem"?670000:action==="profile"||action==="accept"?26000:4096))return fail(413);
      try{body=JSON.parse(bytes)}catch{return fail(400)}
      if(!body||typeof body!=="object"||Array.isArray(body))return fail(400);
    }
    if(action==="create"){
      const name=nameOf(body.name);
      if(!name)return fail(400);
      const token=newSecret(),id=crypto.randomUUID();
      this.sql.exec("INSERT INTO profiles VALUES (?,?,?)",id,await hash(token),name);
      return json({token,name},201);
    }
    const token=request.headers.get("Authorization")?.replace(/^Bearer /,"")||"";
    if(!secret.test(token))return fail(403);
    const me=this.rows("SELECT id,name FROM profiles WHERE token=?",await hash(token))[0];
    if(!me)return fail(403);
    const id=me.id;
    if(action==="status")return json(this.snapshot(me));
    if(action==="push-register"){const status=this.push.register(id,body);return status===200?json({registered:true}):fail(status);}
    if(action.startsWith("headshot"))return this.headshots.handle(action,id,body);
    if(action==="resort-presence"){
      const status=this.sessions.setResort(id,body.resort ?? null);
      return status===200?json(this.snapshot(me)):fail(status);
    }
    if(["session-start","session-join","session-end","session-invite","session-remove"].includes(action)){
      this.sessions.expireInvites();
      const mayInvite=(action==="session-start"||action==="session-invite")&&typeof body.group==="string"&&uuid.test(body.group);
      const pending=()=>this.rows("SELECT id,invited_at FROM buddy_session_members WHERE session=? AND accepted=0 AND inviter=?",body.group??"",id);
      const before=mayInvite?new Map(pending().map(p=>[p.id,p.invited_at])):new Map();
      const status=action==="session-start"?this.sessions.start(id,body):
        action==="session-join"?this.sessions.join(id,body):
        action==="session-invite"?this.sessions.invite(id,body):
        action==="session-remove"?this.sessions.remove(id,body):
        this.sessions.end(id,body.group);
      if(status===200&&this.plus&&action==="session-end")this.finalizePlusAwards(body.group);
      if(status===200&&mayInvite){
        const room=this.sessions.active(body.group);
        if(room)for(const recipient of pending().filter(p=>before.get(p.id)!==p.invited_at)){
          this.push.notify([recipient.id],{kind:"invite",id:room.id,title:"SlopeBuddy invitation",body:me.name+" invited you to a session at "+room.name+"."},{invite:true});
        }
      }
      return status===200?json(this.snapshot(me)):fail(status);
    }
    if(action==="profile"){
      const profile=profileOf(body);
      if(!profile)return fail(400);
      this.storage.transactionSync(()=>this.updateProfile(id,profile));
      return json(this.snapshot({id,name:profile.name}));
    }
    if(["session-buddy-invite","session-buddy-accept","session-buddy-decline","session-buddy-cancel"].includes(action)){
      if(!this.plus)return fail(404);
      const code=this.storage.transactionSync(()=>this.sessionBuddyInvite(id,action,body));
      return code===200?json(this.snapshot(me)):fail(code);
    }
    if(action==="invite"){
      const name=nameOf(body.name);
      if(!name)return fail(400);
      const code=newSecret(), inviteID=crypto.randomUUID(), codeHash=await hash(code);
      this.sql.exec("DELETE FROM invites WHERE sender=? AND expires<?",id,now());
      if(this.rows("SELECT COUNT(*) AS total FROM invites WHERE sender=?",id)[0].total>=25)return fail(409);
      this.sql.exec("INSERT INTO invites VALUES (?,?,?,?,?)",inviteID,codeHash,id,name,now()+(this.plus&&body.direct===true?600:14*86400));
      if(this.plus)this.sql.exec("INSERT OR IGNORE INTO plus_career_awards VALUES (?,?,?,?)",id,"invite",inviteID,now());
      return json({code,id:inviteID},201);
    }
    if(action==="preview"||action==="accept"){
      if(typeof body.code!=="string"||!secret.test(body.code))return fail(400);
      const changesProfile=action==="accept"&&body.name!==undefined;
      const profile=changesProfile?profileOf(body):null;
      if(changesProfile&&!profile)return fail(400);
      const codeHash=await hash(body.code);
      const accepted=this.storage.transactionSync(()=>{
        const invite=this.rows("SELECT invites.id,sender,profiles.name AS inviter FROM invites JOIN profiles ON profiles.id=sender WHERE invites.token=? AND expires>?",codeHash,now())[0];
        if(!invite||invite.sender===id)return fail(404);
        if(action==="preview")return json({inviter:invite.inviter,
          inviterAvatar:this.rows("SELECT image FROM profile_avatars WHERE id=?",invite.sender)[0]?.image||null,
          inviterFacebookPhoto:this.rows("SELECT url FROM profile_photos WHERE id=?",invite.sender)[0]?.url||null});
        if(profile)this.updateProfile(id,profile);
        this.connectBuddies(invite.sender,id);
        this.sql.exec("DELETE FROM invites WHERE id=?",invite.id);
        return profile?{id,name:profile.name}:me;
      });
      return accepted instanceof Response?accepted:json(this.snapshot(accepted));
    }
    if(action==="remove"){
      if(typeof body.id!=="string"||!uuid.test(body.id))return fail(400);
      this.storage.transactionSync(()=>{
        if(this.sessions.areFriends(id,body.id)) this.sessions.removeFriend(id,body.id);
        this.sql.exec("DELETE FROM friends WHERE a=? AND b=?",...[id,body.id].sort());
        this.sql.exec("DELETE FROM ski_groups WHERE (host=? AND guest=?) OR (host=? AND guest=?)",id,body.id,body.id,id);
        this.sql.exec("DELETE FROM invites WHERE id=? AND sender=?",body.id,id);
      });
      return json(this.snapshot(me));
    }
    if(action==="presence"){
      if(typeof body.active!=="boolean"||!Number.isFinite(body.generation)||Math.abs(now()-body.generation)>86400)return fail(400);
      const host=body.group||null;
      if(body.active&&(!host||!this.canJoin(id,host)))return fail(403);
      this.storage.transactionSync(()=>{
        const result=this.rows("INSERT INTO presence VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET generation=excluded.generation,active=excluded.active WHERE excluded.generation>presence.generation RETURNING id",id,body.generation,Number(body.active));
        if(!result.length)return;
        this.sql.exec("DELETE FROM locations WHERE id=?",id);
        this.sql.exec("DELETE FROM active_groups WHERE id=?",id);
        this.sql.exec("DELETE FROM location_metrics WHERE id=?",id);
        if(body.active){
          this.sql.exec("INSERT INTO active_groups VALUES (?,?)",id,host);
          this.sql.exec("DELETE FROM session_scores WHERE id=? AND host<>?",id,host);
        }else this.sql.exec("DELETE FROM session_scores WHERE id=?",id);
      });
      return json(this.snapshot(me));
    }
    if(action.startsWith("plus-")){
      if(!this.plus)return fail(404);
      const status=this.plusAction(id,action,body);
      if(status===200){const alarm=await this.storage.getAlarm();const next=Date.now()+86400*1000;if(alarm===null||alarm>next)await this.storage.setAlarm(next)}
      return status===200?json(this.snapshot(me)):fail(status);
    }
    if(action==="stats-sharing"){
      const host=body.group;
      if(typeof body.active!=="boolean"||typeof host!=="string"||!this.canJoin(id,host))return fail(403);
      this.sql.exec("DELETE FROM session_scores WHERE id=?",id);
      if(this.plus&&!body.active)this.sql.exec("DELETE FROM plus_entries WHERE id=?",id);
      if(body.active){
        this.sql.exec("INSERT INTO session_scores(id,host,enabled,time,runs,mi,ft) VALUES (?,?,1,?,NULL,NULL,NULL)",id,host,now());
        if(await this.storage.getAlarm()===null)await this.storage.setAlarm(Date.now()+86400*1000);
      }
      return json(this.snapshot(me));
    }
    if(action==="location"){
      const p=body.location;
      if(!p||![p.latitude,p.longitude,p.time,p.accuracy].every(Number.isFinite)||
        Math.abs(p.latitude)>90||Math.abs(p.longitude)>180||Math.abs(now()-p.time)>90||p.accuracy<=0||p.accuracy>45)return fail(400);
      const current=this.rows("SELECT generation,active FROM presence WHERE id=?",id)[0];
      const host=this.rows("SELECT host FROM active_groups WHERE id=?",id)[0]?.host;
      if(!current?.active||current.generation!==body.generation||!host||!this.canJoin(id,host))return fail(409);
      this.storage.transactionSync(()=>{
        const updated=this.rows("INSERT INTO locations VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET latitude=excluded.latitude,longitude=excluded.longitude,time=excluded.time,accuracy=excluded.accuracy WHERE excluded.time>locations.time RETURNING id",id,p.latitude,p.longitude,p.time,p.accuracy);
        if(updated.length){
          this.sql.exec("INSERT OR REPLACE INTO location_metrics VALUES (?,?,?,?)",id,p.time,metric(p.speed,0,100),metric(p.elevation,-500,9000));
          const score=body.stats;
          if(score&&Number.isInteger(score.runs)&&metric(score.runs,0,1000)!==null&&metric(score.mi,0,500)!==null&&metric(score.ft,0,500000)!==null){
            this.sql.exec("UPDATE session_scores SET time=?,runs=?,mi=?,ft=? WHERE id=? AND host=? AND enabled=1",p.time,score.runs,score.mi,score.ft,id,host);
            if(this.plus)
              this.sql.exec("UPDATE session_scores SET recording=? WHERE id=? AND host=? AND enabled=1",typeof score.recording==="string"&&uuid.test(score.recording)?score.recording.toLowerCase():null,id,host);

          }
        }
      });
      if(this.plus)this.awardPlusChallenge(host);
      if(await this.storage.getAlarm()===null)await this.storage.setAlarm(Date.now()+ttl*1000);
      return json(this.snapshot(me));
    }
    if(action==="safety"){
      if(!["ok","hurt","emergency"].includes(body.status))return fail(400);
      const host=body.group||this.liveGroup(id);
      if(!host||!this.canJoin(id,host))return fail(409);
      if(body.status==="ok")this.sql.exec("DELETE FROM ski_safety WHERE id=? AND host=?",id,host);
      else {
        const newIncident=this.storage.transactionSync(()=>{
        const incident=crypto.randomUUID(),time=now();
        const changed=this.rows(`INSERT INTO ski_safety VALUES (?,?,?,?,?,NULL,NULL,0)
          ON CONFLICT(id) DO UPDATE SET host=excluded.host,status=excluded.status,incident=excluded.incident,
            time=excluded.time,found_by=NULL,found_at=NULL,dismissed=0
          WHERE ski_safety.status<>excluded.status OR ski_safety.host IS NOT excluded.host
          RETURNING incident`,id,host,body.status,incident,time);
        if(changed.length)this.sql.exec("INSERT INTO buddy_safety_alerts VALUES (?,?,?,?,?)",incident,host,id,body.status,time);
        this.sql.exec("DELETE FROM buddy_safety_alerts WHERE time<=?",time-safetyAlertTTL);
        return changed.length?incident:null;
      });
      if(newIncident){
        const recipients=this.rows("SELECT id FROM buddy_session_members WHERE session=? AND accepted=1 AND id<>?",host,id).map(p=>p.id);
        const emergency=body.status==="emergency";
        this.push.notify(recipients,{kind:"safety",id:newIncident,title:emergency?"SlopeBuddy Emergency":"SlopeBuddy buddy alert",body:me.name+(emergency?" reported an emergency. Contact ski patrol or call 911 if needed.":" reported they’re hurt.")});
      }
      }
      return json(this.snapshot(me));
    }
    if(action==="found"){
      if(typeof body.id!=="string"||!uuid.test(body.id)||body.id===id||
         typeof body.incident!=="string"||!uuid.test(body.incident))return fail(400);
      const host=body.group||this.liveGroup(id);
      if(!host||!this.canJoin(id,host)||!this.canJoin(body.id,host))return fail(409);
      const updated=this.storage.transactionSync(()=>{
        const result=this.rows("UPDATE ski_safety SET found_by=?,found_at=? WHERE id=? AND host=? AND incident=? AND found_by IS NULL RETURNING id",me.name,now(),body.id,host,body.incident);
        if(result.length)this.sql.exec("INSERT OR REPLACE INTO buddy_found_profiles VALUES (?,?)",body.incident,id);
        return result;
      });
      if(updated.length)this.push.notify([body.id],{kind:"found",id:body.incident,title:"Found You",body:me.name+" found you. Help is on the way."});
      return updated.length?json(this.snapshot(me)):fail(409);
    }
    if(action==="dismiss"){
      if(typeof body.incident!=="string"||!uuid.test(body.incident))return fail(400);
      this.sql.exec("UPDATE ski_safety SET dismissed=1 WHERE id=? AND incident=? AND found_at IS NOT NULL",id,body.incident);
      return json(this.snapshot(me));
    }
    return fail(404);
  }

  updateProfile(id,{name,facebook,avatar}) {
    this.sql.exec("UPDATE profiles SET name=? WHERE id=?",name,id);
    if(facebook)this.sql.exec("INSERT OR REPLACE INTO profile_photos VALUES (?,?)",id,facebook);
    else this.sql.exec("DELETE FROM profile_photos WHERE id=?",id);
    if(avatar)this.sql.exec("INSERT OR REPLACE INTO profile_avatars VALUES (?,?)",id,avatar);
    else if(avatar!==undefined)this.sql.exec("DELETE FROM profile_avatars WHERE id=?",id);
  }

  connectBuddies(sender,recipient){
    const already=this.sessions.areFriends(sender,recipient);
    this.sql.exec("INSERT OR IGNORE INTO friends VALUES (?,?)",...[sender,recipient].sort());
    this.sql.exec("INSERT OR IGNORE INTO ski_groups VALUES (?,?)",sender,recipient);
    if(this.plus){
      if(!already){
        const at=now();
        for(const [owner,kind,peer] of [[sender,"outgoing",recipient],[recipient,"incoming",sender],[sender,"connection",recipient],[recipient,"connection",sender]])
          this.sql.exec("INSERT OR IGNORE INTO plus_career_awards VALUES (?,?,?,?)",owner,kind,peer,at);
      }
      this.sql.exec("DELETE FROM session_buddy_invites WHERE (sender=? AND recipient=?) OR (sender=? AND recipient=?)",sender,recipient,recipient,sender);
    }
  }

  sessionBuddyInvite(id,action,body){
    const at=now();
    this.sql.exec("DELETE FROM session_buddy_invites WHERE expires<=?",at);
    if(action==="session-buddy-invite"){
      const peer=body.id,room=body.group;
      if(typeof peer!=="string"||!uuid.test(peer)||peer===id||typeof room!=="string"||!uuid.test(room))return 400;
      // An authenticated, accepted co-member is the only eligible target. The
      // roster is not a public directory and pending session invitees are excluded.
      if(!this.canJoin(id,room)||!this.canJoin(peer,room))return 403;
      if(this.sessions.areFriends(id,peer))return 200;
      const same=this.rows("SELECT * FROM session_buddy_invites WHERE sender=? AND recipient=?",id,peer)[0];
      const reverse=this.rows("SELECT * FROM session_buddy_invites WHERE sender=? AND recipient=? AND state='pending'",peer,id)[0];
      if(same?.state==="pending"||reverse)return 200;
      if(same?.state==="declined"&&same.created>at-3600)return 409;
      if(this.rows("SELECT COUNT(*) AS total FROM session_buddy_invites WHERE sender=? AND state='pending'",id)[0].total>=25)return 409;
      const event=crypto.randomUUID();
      this.sql.exec("DELETE FROM session_buddy_invites WHERE sender=? AND recipient=?",id,peer);
      this.sql.exec("INSERT INTO session_buddy_invites VALUES (?,?,?,?,?,'pending')",event,id,peer,at,at+14*86400);
      this.sql.exec("INSERT OR IGNORE INTO plus_career_awards VALUES (?,?,?,?)",id,"invite",event,at);
      return 200;
    }
    if(typeof body.id!=="string"||!uuid.test(body.id))return 400;
    const row=this.rows("SELECT * FROM session_buddy_invites WHERE id=? AND state='pending'",body.id)[0];
    if(!row)return 404;
    if(action==="session-buddy-cancel"){
      if(row.sender!==id)return 403;
      this.sql.exec("DELETE FROM session_buddy_invites WHERE id=?",row.id);
    }else{
      if(row.recipient!==id)return 403;
      if(action==="session-buddy-accept")this.connectBuddies(row.sender,id);
      else this.sql.exec("UPDATE session_buddy_invites SET state='declined',created=?,expires=? WHERE id=?",at,at+3600,row.id);
    }
    return 200;
  }

  sessionBuddyInvites(id){
    this.sql.exec("DELETE FROM session_buddy_invites WHERE expires<=?",now());
    return this.rows(`SELECT i.id,i.sender,i.recipient,i.created AS createdAt,p.id AS personID,p.name,a.image AS avatar
      FROM session_buddy_invites i JOIN profiles p ON p.id=CASE WHEN i.sender=? THEN i.recipient ELSE i.sender END
      LEFT JOIN profile_avatars a ON a.id=p.id WHERE (i.sender=? OR i.recipient=?) AND i.state='pending' ORDER BY i.created`,id,id,id)
      .map(({id:inviteID,sender,personID,name,avatar,createdAt})=>({id:inviteID,personID,name,avatar,createdAt,direction:sender===id?"outgoing":"incoming"}));
  }

  canJoin(id,host) {
    return this.sessions.canJoin(id,host);
  }

  liveGroup(id,maxAge=liveFix) {
    const host=this.rows("SELECT host FROM active_groups JOIN locations USING(id) WHERE id=? AND time>?",id,now()-maxAge)[0]?.host;
    return host&&this.canJoin(id,host)?host:null;
  }

  plusAction(id,action,body){
    const group=body.group;
    if(action==="plus-delete-result"){
      if(body.id==="all"){this.sql.exec("DELETE FROM plus_results WHERE id=?",id);return 200}
      if(typeof body.id!=="string"||!uuid.test(body.id))return 400;
      this.sql.exec("DELETE FROM plus_results WHERE id=? AND recording=?",id,body.id.toLowerCase());return 200;
    }
    if(typeof group!=="string"||!uuid.test(group))return 400;
    const active=this.sessions.active(group);
    if(!active||!this.canJoin(id,group))return 403;
    const current=this.rows("SELECT * FROM plus_challenges WHERE room=?",group)[0];
    if(action==="plus-create-challenge"){
      if(active.owner!==id)return 403;
      const max={runs:500,mi:200,ft:250000}[body.metric];
      if(!["runs","mi","ft"].includes(body.metric)||!max||!Number.isFinite(body.goal)||body.goal<1||body.goal>max||
         !["individual","group","team"].includes(body.kind))return 400;
      if(body.metric==="runs"&&!Number.isInteger(body.goal))return 400;
      const next=crypto.randomUUID();
      this.storage.transactionSync(()=>{
        if(current)this.sql.exec("DELETE FROM plus_entries WHERE challenge=?",current.id);
        this.sql.exec("INSERT OR REPLACE INTO plus_challenges VALUES (?,?,?,?,?,?)",group,next,body.metric,body.goal,body.kind,now());
      });return 200;
    }
    if(action==="plus-end-challenge"){
      if(active.owner!==id)return 403;
      if(current)this.storage.transactionSync(()=>{this.sql.exec("DELETE FROM plus_entries WHERE challenge=?",current.id);this.sql.exec("DELETE FROM plus_challenges WHERE room=?",group)});
      return 200;
    }
    if(action==="plus-join-challenge"){
      if(!current||current.id!==body.id||!["A","B","solo","leave"].includes(body.team))return 409;
      if(body.team==="leave"){this.sql.exec("DELETE FROM plus_entries WHERE challenge=? AND id=?",current.id,id);return 200}
      if(!this.rows("SELECT 1 FROM session_scores WHERE id=? AND host=? AND enabled=1",id,group).length)return 403;
      if(current.kind==="team"?!["A","B"].includes(body.team):body.team!=="solo")return 400;
      this.sql.exec("INSERT OR REPLACE INTO plus_entries VALUES (?,?,?)",current.id,id,body.team);this.awardPlusChallenge(group);return 200;
    }
    if(action==="plus-save-result"){
      const score=this.rows(`SELECT s.* FROM session_scores s JOIN active_groups g ON g.id=s.id AND g.host=s.host JOIN locations l ON l.id=s.id WHERE s.id=? AND s.host=? AND s.enabled=1 AND s.time>? AND l.time>?`,id,group,now()-liveFix,now()-liveFix)[0];
      if(!score||!score.recording||!score.runs)return 409;
      const existing=this.rows("SELECT room FROM plus_results WHERE id=? AND recording=?",id,score.recording)[0];
      if(existing&&existing.room!==group)return 409;
      this.sql.exec(`INSERT INTO plus_results VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id,recording) DO UPDATE SET time=excluded.time,runs=excluded.runs,mi=excluded.mi,ft=excluded.ft`,id,score.recording,group,active.name,score.time,score.runs,score.mi,score.ft);
      return 200;
    }
    return 404;
  }

  awardPlusChallenge(host){
    if(!this.plus||!this.sessions.active(host))return;
    const challenge=this.rows("SELECT * FROM plus_challenges WHERE room=? AND created>?",host,now()-86400)[0];
    if(!challenge||!["ft","runs","mi"].includes(challenge.metric))return;
    const rows=this.rows(`SELECT s.id,s.ft,s.mi,s.runs,e.team FROM plus_entries e JOIN session_scores s ON s.id=e.id
      JOIN active_groups g ON g.id=s.id AND g.host=s.host JOIN locations l ON l.id=s.id
      WHERE e.challenge=? AND s.host=? AND s.enabled=1 AND s.runs IS NOT NULL AND s.time>? AND l.time>?`,challenge.id,host,now()-liveFix,now()-liveFix).filter(r=>this.canJoin(r.id,host));
    const sum=items=>items.reduce((total,r)=>total+r[challenge.metric],0);
    const winners=challenge.kind==="individual"?rows.filter(r=>r[challenge.metric]>=challenge.goal):
      challenge.kind==="group"?(sum(rows)>=challenge.goal?rows:[]):
      ["A","B"].flatMap(team=>{const members=rows.filter(r=>r.team===team);return sum(members)>=challenge.goal?members:[]});
    for(const r of winners)this.sql.exec("INSERT OR IGNORE INTO plus_career_awards VALUES (?,?,?,?)",r.id,"challenge",challenge.id,now());
  }

  finalizePlusAwards(room){
    if(!this.plus||typeof room!=="string"||this.sessions.active(room))return;
    const session=this.rows("SELECT ended,started FROM buddy_sessions WHERE id=?",room)[0];
    if(!session)return;
    this.storage.transactionSync(()=>{
      if(this.rows("SELECT 1 FROM plus_final_rooms WHERE room=?",room).length)return;
      const results=this.rows("SELECT id,SUM(runs) runs,SUM(mi) mi,SUM(ft) ft FROM plus_results WHERE room=? GROUP BY id",room);
      if(!results.length)return;
      const ended=session.ended??session.started+16*3600;
      this.sql.exec("INSERT OR IGNORE INTO plus_final_rooms VALUES (?,?)",room,ended);
      if(results.length<2)return;
      const winners=new Set();
      for(const key of ["runs","mi","ft"]){const best=Math.max(...results.map(r=>r[key]));if(best>0)for(const r of results.filter(r=>r[key]===best))winners.add(r.id);}
      for(const winner of winners)this.sql.exec("INSERT OR IGNORE INTO plus_career_awards VALUES (?,?,?,?)",winner,"win",room,ended);
    });
  }

  careerAchievements(id){
    // Finish archived competitions after the room closes or reaches its 16-hour expiry.
    for(const row of this.rows(`SELECT DISTINCT r.room FROM plus_results r JOIN buddy_sessions s ON s.id=r.room
      LEFT JOIN plus_final_rooms f ON f.room=r.room WHERE r.id=? AND f.room IS NULL AND (s.ended IS NOT NULL OR s.started<=?)`,id,now()-16*3600))this.finalizePlusAwards(row.room);
    const wins=this.rows("SELECT time FROM plus_career_awards WHERE id=? AND kind='win' ORDER BY time,event",id);
    const challenges=this.rows("SELECT time FROM plus_career_awards WHERE id=? AND kind='challenge' ORDER BY time,event",id);
    const social=kind=>this.rows("SELECT event,time FROM plus_career_awards WHERE id=? AND kind=? ORDER BY time,event",id,kind);
    const invitations=social("invite"),outgoing=social("outgoing"),incoming=social("incoming"),connections=social("connection");
    const socialEarned={};
    for(const [key,rows,goal] of [["first-invite",invitations,1],["invite-accepted",outgoing,1],["accepted-invite",incoming,1],["five-buddies",connections,5],["ten-buddies",connections,10]])
      if(rows.length>=goal)socialEarned[key]=rows[goal-1].time;
    return {invitations:invitations.length,outgoingAccepted:outgoing.length,incomingAccepted:incoming.length,connections:connections.length,socialEarned,
      recentConnections:connections.filter(r=>r.time>=now()-7*86400).map(r=>({id:r.event,time:r.time})),wins:wins.length,firstWinAt:wins[0]?.time??null,tenthWinAt:wins[9]?.time??null,challenges:challenges.length,firstChallengeAt:challenges[0]?.time??null,fifthChallengeAt:challenges[4]?.time??null};
  }

  plusSnapshot(id,host,scores){
    if(!this.plus)return {};
    const plusCareer=this.careerAchievements(id);
    this.sql.exec("DELETE FROM plus_results WHERE time<=?",now()-400*86400);
    this.sql.exec("DELETE FROM plus_entries WHERE challenge IN (SELECT id FROM plus_challenges WHERE created<=?)",now()-86400);
    this.sql.exec("DELETE FROM plus_challenges WHERE created<=?",now()-86400);
    const challenge=host&&this.canJoin(id,host)?this.rows("SELECT id,metric,goal,kind FROM plus_challenges WHERE room=?",host)[0]:null;
    const entries=challenge?this.rows("SELECT id,team FROM plus_entries WHERE challenge=?",challenge.id).filter(e=>this.canJoin(e.id,host)):[];
    // Archived sharing is explicitly consented to per recording; current friends only for season totals.
    const date=new Date(),parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"numeric"}).formatToParts(date);
    const year=Number(parts.find(p=>p.type==="year").value)-(Number(parts.find(p=>p.type==="month").value)<7?1:0);
    const seasonStart=Date.UTC(year,6,1,4)/1000;
    const rivals=this.rows(`SELECT p.id,p.name,SUM(r.runs) runs,SUM(r.mi) mi,SUM(r.ft) ft FROM plus_results r JOIN profiles p ON p.id=r.id WHERE r.time>=? AND (r.id=? OR EXISTS(SELECT 1 FROM friends f WHERE (f.a=? AND f.b=r.id) OR (f.b=? AND f.a=r.id))) GROUP BY p.id,p.name ORDER BY ft DESC LIMIT 51`,seasonStart,id,id,id);
    const ownResults=this.rows("SELECT recording,room,resort,time,runs,mi,ft FROM plus_results WHERE id=? ORDER BY time DESC LIMIT 30",id);
    const rooms=[...new Set(ownResults.map(r=>r.room))].slice(0,12);
    const recaps=rooms.map(room=>{
      const own=ownResults.find(r=>r.room===room);
      return {room,resort:own.resort,time:own.time,rows:this.rows(`SELECT p.id,p.name,SUM(r.runs) runs,SUM(r.mi) mi,SUM(r.ft) ft FROM plus_results r JOIN profiles p ON p.id=r.id WHERE r.room=? GROUP BY p.id,p.name ORDER BY ft DESC LIMIT 51`,room)};
    });
    return {plusCareer,plusChallenge:challenge?{...challenge,entries}:null,plusSeason:year,plusRivals:rivals,plusResults:ownResults,plusRecaps:recaps};
  }

  snapshot(me) {
    const id=me.id;
    const list=this.rows(`SELECT profiles.id,profiles.name,profile_photos.url AS facebookPhoto,profile_avatars.image AS avatar
      FROM friends JOIN profiles ON profiles.id=CASE WHEN a=? THEN b ELSE a END
      LEFT JOIN profile_photos ON profile_photos.id=profiles.id
      LEFT JOIN profile_avatars ON profile_avatars.id=profiles.id WHERE a=? OR b=?`,id,id,id);
    const groups=this.rows("SELECT DISTINCT profiles.id,profiles.name FROM ski_groups JOIN profiles ON profiles.id=host WHERE host=? OR guest=? ORDER BY host=? DESC,profiles.name",id,id,id);
    const liveSessions=this.sessions.listFor(id);
    const host=this.liveGroup(id,ttl)||liveSessions.find(room=>room.joined)?.id;
    const safetyAlerts=host?this.rows(`SELECT s.id,p.name,s.status,s.incident,a.image AS avatar,ph.url AS facebookPhoto
      FROM buddy_safety_alerts s JOIN profiles p ON p.id=s.id
      LEFT JOIN profile_avatars a ON a.id=s.id LEFT JOIN profile_photos ph ON ph.id=s.id
      WHERE s.host=? AND s.id<>? AND s.time>? ORDER BY s.time DESC LIMIT 20`,host,id,now()-safetyAlertTTL)
        .filter(alert=>this.canJoin(alert.id,host)):[];
    const own=this.rows("SELECT status,incident,found_by AS foundBy,found_at AS foundAt,dismissed FROM ski_safety WHERE id=?",id)[0];
    const receipt=own?.foundBy&&!own.dismissed&&own.foundAt>now()-receiptTTL?
      {incident:own.incident,name:own.foundBy,...(this.rows(`SELECT f.id,a.image AS avatar,p.url AS facebookPhoto
        FROM buddy_found_profiles f LEFT JOIN profile_avatars a ON a.id=f.id LEFT JOIN profile_photos p ON p.id=f.id
        WHERE f.incident=?`,own.incident)[0]||{})}:null;
    const skiers=host?this.rows(`SELECT profiles.id,profiles.name,latitude,longitude,locations.time,accuracy,
      speed,elevation,ski_safety.status AS safety,incident,found_by AS foundBy
      FROM active_groups JOIN locations USING(id) JOIN profiles USING(id)
      LEFT JOIN location_metrics ON location_metrics.id=profiles.id AND location_metrics.time=locations.time
      LEFT JOIN ski_safety ON ski_safety.id=profiles.id AND ski_safety.host=active_groups.host
      WHERE active_groups.host=? AND profiles.id<>? AND locations.time>?`,host,id,now()-liveFix)
        .filter(member=>this.canJoin(member.id,host))
        .map(({id,name,time,latitude,longitude,accuracy,speed,elevation,safety,incident,foundBy})=>
          ({id,name,status:"accepted",safety:safety||"ok",incident,foundBy,location:{time,latitude,longitude,accuracy,speed,elevation}})):[];
    const statsSharing=!!(host&&this.canJoin(id,host)&&this.rows("SELECT enabled FROM session_scores WHERE id=? AND host=? AND enabled=1",id,host).length);
    const sessionStats=host&&this.canJoin(id,host)?this.rows(`SELECT s.id,p.name,s.runs,s.mi,s.ft FROM session_scores s
      JOIN profiles p ON p.id=s.id JOIN active_groups g ON g.id=s.id AND g.host=s.host
      JOIN locations l ON l.id=s.id WHERE s.host=? AND s.enabled=1 AND s.runs IS NOT NULL AND s.time>? AND l.time>?`,host,now()-liveFix,now()-liveFix)
      .filter(row=>this.canJoin(row.id,host)):[];
    return {...this.plusSnapshot(id,host,sessionStats),...(this.plus?{sessionBuddyInvites:this.sessionBuddyInvites(id)}:{}),statsSharing,sessionStats,pushAvailable:this.pushAvailable,selfID:id,nearby:this.sessions.nearby(id),name:me.name,facebookPhoto:this.rows("SELECT url FROM profile_photos WHERE id=?",id)[0]?.url,groups,skiers,liveSessions,safetyAlerts,safety:host&&own?this.rows("SELECT status FROM ski_safety WHERE id=? AND host=?",id,host)[0]?.status||"ok":"ok",receipt,members:[
      ...list.map(({id,name,facebookPhoto,avatar})=>({id,name,facebookPhoto,avatar,status:"accepted",location:null})),
      ...this.rows("SELECT id,name,'invited' AS status FROM invites WHERE sender=? AND expires>?",id,now())
    ]};
  }

  async alarm() {
    this.sql.exec("DELETE FROM locations WHERE time<=?",now()-ttl);
    this.sql.exec("DELETE FROM location_metrics WHERE time<=?",now()-ttl);
    this.sql.exec("DELETE FROM session_scores WHERE time<=?",now()-86400);
    this.sql.exec("DELETE FROM ski_safety WHERE COALESCE(found_at,time)<=? AND id NOT IN (SELECT id FROM locations)",now()-receiptTTL);
    this.sql.exec("DELETE FROM buddy_found_profiles WHERE incident NOT IN (SELECT incident FROM ski_safety)");
    const next=this.rows("SELECT MIN(time) AS min FROM locations")[0].min;
    const scoreNext=this.rows("SELECT MIN(time) AS min FROM session_scores")[0].min;
    const times=[next===null?Infinity:next+ttl,scoreNext===null?Infinity:scoreNext+86400];
    if(this.plus){
      for(const r of this.rows(`SELECT DISTINCT p.room FROM plus_results p JOIN buddy_sessions s ON s.id=p.room
        LEFT JOIN plus_final_rooms f ON f.room=p.room WHERE f.room IS NULL AND (s.ended IS NOT NULL OR s.started<=?)`,now()-16*3600))this.finalizePlusAwards(r.room);
      this.sql.exec("DELETE FROM plus_results WHERE time<=?",now()-400*86400);
      this.sql.exec("DELETE FROM plus_entries WHERE challenge IN (SELECT id FROM plus_challenges WHERE created<=?)",now()-86400);
      this.sql.exec("DELETE FROM plus_challenges WHERE created<=?",now()-86400);
      const savedNext=this.rows("SELECT MIN(time) AS min FROM plus_results")[0].min;
      const challengeNext=this.rows("SELECT MIN(created) AS min FROM plus_challenges")[0].min;
      times.push(savedNext===null?Infinity:savedNext+400*86400,challengeNext===null?Infinity:challengeNext+86400);
    }
    const soon=Math.min(...times);
    if(Number.isFinite(soon))await this.storage.setAlarm(Math.max(Date.now()+1000,soon*1000));
  }
}

export function invitationPage() {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SlopeBuddy invitation</title><style>body{font:18px system-ui;max-width:30rem;margin:3rem auto;padding:1rem;color:#071b36;background:#e9f5fc}a{display:block;margin-top:1rem;padding:.7rem;text-align:center;border-radius:.7rem;background:#ff6805;color:white;font:inherit;font-weight:700;text-decoration:none}a[hidden]{display:none}</style><h1>SlopeBuddy invitation</h1><p id="message">You were invited to be Buddies in SlopeBuddy.</p><a id="open" hidden>Join in SlopeBuddy</a><p>Download the app and then accept the invite.</p><a href="https://apps.apple.com/app/id6846233511">Download from the App Store</a><script>const fragment=location.hash.slice(1),separator=fragment.indexOf('~'),code=separator<0?fragment:fragment.slice(0,separator);if(/^[a-f0-9.-]{73}$/i.test(code)){const open=document.querySelector('#open');open.href='slopebuddy://invite?code='+encodeURIComponent(code)+'&confirm=1';open.hidden=false;if(separator>=0){try{const name=decodeURIComponent(fragment.slice(separator+1)).trim().slice(0,40);if(name)document.querySelector('#message').textContent=name+' invited you to be Buddies in SlopeBuddy.'}catch{}}}</script></html>`,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
}

