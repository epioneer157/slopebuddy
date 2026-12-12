const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const secret = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?:\.[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})?$/i;
const json = (body, status = 200) => Response.json(body, {status, headers: {"Cache-Control":"no-store"}});
const fail = status => json({error:status}, status);
const newSecret = () => crypto.randomUUID()+"."+crypto.randomUUID();
const hash = async input => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(input))),byte=>byte.toString(16).padStart(2,"0")).join("");
const nameOf = value => typeof value === "string" ? value.trim().slice(0,40) : "";
const now = () => Date.now()/1000;
const ttl = 300;

export class SkiFriends {
  constructor(state) {
    this.storage=state.storage;
    this.sql=state.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY, token TEXT UNIQUE, name TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS invites(id TEXT PRIMARY KEY, token TEXT UNIQUE, sender TEXT, name TEXT, expires REAL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS friends(a TEXT,b TEXT,PRIMARY KEY(a,b))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS locations(id TEXT PRIMARY KEY,latitude REAL,longitude REAL,time REAL,accuracy REAL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS presence(id TEXT PRIMARY KEY, generation REAL, active INTEGER)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS ski_groups(host TEXT, guest TEXT, PRIMARY KEY(host,guest))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS active_groups(id TEXT PRIMARY KEY, host TEXT)");
  }

  rows(query,...params) { return this.sql.exec(query,...params).toArray(); }

  async fetch(request) {
    const action=new URL(request.url).pathname.split("/")[2];
    if(request.method!==(action==="status"?"GET":"POST"))return fail(405);
    let body={};
    if(request.method==="POST"){
      const bytes=await request.text();
      if(bytes.length>4096)return fail(413);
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
    if(action==="invite"){
      const name=nameOf(body.name);
      if(!name)return fail(400);
      const code=newSecret(), inviteID=crypto.randomUUID(), codeHash=await hash(code);
      this.sql.exec("DELETE FROM invites WHERE sender=? AND expires<?",id,now());
      if(this.rows("SELECT COUNT(*) AS total FROM invites WHERE sender=?",id)[0].total>=25)return fail(409);
      this.sql.exec("INSERT INTO invites VALUES (?,?,?,?,?)",inviteID,codeHash,id,name,now()+14*86400);
      return json({code,id:inviteID},201);
    }
    if(action==="preview"||action==="accept"){
      if(typeof body.code!=="string"||!secret.test(body.code))return fail(400);
      const codeHash=await hash(body.code);
      return this.storage.transactionSync(()=>{
        const invite=this.rows("SELECT invites.id,sender,profiles.name AS inviter FROM invites JOIN profiles ON profiles.id=sender WHERE invites.token=? AND expires>?",codeHash,now())[0];
        if(!invite||invite.sender===id)return fail(404);
        if(action==="preview")return json({inviter:invite.inviter});
        const pair=[invite.sender,id].sort();
        this.sql.exec("INSERT OR IGNORE INTO friends VALUES (?,?)",...pair);
        this.sql.exec("INSERT OR IGNORE INTO ski_groups VALUES (?,?)",invite.sender,id);
        this.sql.exec("DELETE FROM invites WHERE id=?",invite.id);
        return json(this.snapshot(me));
      });
    }
    if(action==="remove"){
      if(typeof body.id!=="string"||!uuid.test(body.id))return fail(400);
      this.storage.transactionSync(()=>{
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
        if(body.active)this.sql.exec("INSERT INTO active_groups VALUES (?,?)",id,host);
      });
      return json(this.snapshot(me));
    }
    if(action==="location"){
      const p=body.location;
      if(!p||![p.latitude,p.longitude,p.time,p.accuracy].every(Number.isFinite)||
        Math.abs(p.latitude)>90||Math.abs(p.longitude)>180||Math.abs(now()-p.time)>90||p.accuracy<=0||p.accuracy>45)return fail(400);
      const current=this.rows("SELECT generation,active FROM presence WHERE id=?",id)[0];
      const host=this.rows("SELECT host FROM active_groups WHERE id=?",id)[0]?.host;
      if(!current?.active||current.generation!==body.generation||!host||!this.canJoin(id,host))return fail(409);
      this.sql.exec("INSERT INTO locations VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET latitude=excluded.latitude,longitude=excluded.longitude,time=excluded.time,accuracy=excluded.accuracy WHERE excluded.time>locations.time",id,p.latitude,p.longitude,p.time,p.accuracy);
      if(await this.storage.getAlarm()===null)await this.storage.setAlarm(Date.now()+ttl*1000);
      return json(this.snapshot(me));
    }
    return fail(404);
  }

  canJoin(id,host) {
    return this.rows("SELECT 1 FROM ski_groups WHERE host=? AND (guest=? OR host=?) LIMIT 1",host,id,id).length>0;
  }

  snapshot(me) {
    const id=me.id;
    const list=this.rows("SELECT profiles.id,profiles.name FROM friends JOIN profiles ON profiles.id=CASE WHEN a=? THEN b ELSE a END WHERE a=? OR b=?",id,id,id);
    const groups=this.rows("SELECT DISTINCT profiles.id,profiles.name FROM ski_groups JOIN profiles ON profiles.id=host WHERE host=? OR guest=? ORDER BY host=? DESC,profiles.name",id,id,id);
    const host=this.rows("SELECT host FROM active_groups JOIN locations USING(id) WHERE id=? AND time>?",id,now()-ttl)[0]?.host;
    const skiers=host&&this.canJoin(id,host)?
      this.rows("SELECT profiles.id,profiles.name,latitude,longitude,time,accuracy FROM active_groups JOIN locations USING(id) JOIN profiles USING(id) WHERE host=? AND id<>? AND time>? AND (id=? OR id IN (SELECT guest FROM ski_groups WHERE host=?))",host,id,now()-ttl,host,host)
        .map(({id,name,time,latitude,longitude,accuracy})=>({id,name,status:"accepted",location:{time,latitude,longitude,accuracy}})):[];
    return {name:me.name,groups,skiers,members:[
      ...list.map(({id,name})=>({id,name,status:"accepted",location:null})),
      ...this.rows("SELECT id,name,'invited' AS status FROM invites WHERE sender=? AND expires>?",id,now())
    ]};
  }

  async alarm() {
    this.sql.exec("DELETE FROM locations WHERE time<=?",now()-ttl);
    const next=this.rows("SELECT MIN(time) AS min FROM locations")[0].min;
    if(next!==null)await this.storage.setAlarm(Math.max(Date.now()+1000,(next+ttl)*1000));
  }
}

export function invitationPage() {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SlopeBuddy invitation</title><style>body{font:18px system-ui;max-width:30rem;margin:3rem auto;padding:1rem;color:#071b36;background:#e9f5fc}a,button{display:block;margin-top:1rem;padding:.7rem;text-align:center;border:0;border-radius:.7rem;background:#ff6805;color:white;font:inherit;font-weight:700}input{width:95%;padding:.5rem}</style><h1>SlopeBuddy invitation</h1><p>Join the friends list on an iPhone with SlopeBuddy installed. You may be asked for your name the first time.</p><a id="open" hidden>Join in SlopeBuddy</a><p>If the app doesn’t open, copy the code and paste it into Buddies.</p><input id="code" readonly aria-label="Invitation code"><button id="copy">Copy code</button><output id="feedback"></output><script>const code=location.hash.slice(1);if(/^[a-f0-9.-]{73}$/i.test(code)){document.querySelector('#code').value=code;const open=document.querySelector('#open');open.href='slopebuddy://invite?code='+encodeURIComponent(code);open.hidden=false;document.querySelector('#copy').onclick=async()=>{try{await navigator.clipboard.writeText(code);document.querySelector('#feedback').textContent='Copied.'}catch{document.querySelector('#code').select()}}}</script></html>`,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
}
