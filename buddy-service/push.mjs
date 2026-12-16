// APNs token credentials are separate from App Store Connect keys.
// No push is sent without all three secrets. Device tokens never enter API rosters.
const encoder=new TextEncoder();
const b64url=bytes=>btoa(String.fromCharCode(...bytes)).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
const encode=value=>b64url(encoder.encode(JSON.stringify(value)));
export const pushConfigured=env=>Boolean(env.APNS_KEY_ID&&env.APNS_TEAM_ID&&env.APNS_PRIVATE_KEY);
export class BuddyPush {
  constructor(state,env){this.state=state;this.env=env;this.sql=state.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS buddy_push_devices(token TEXT PRIMARY KEY,id TEXT NOT NULL,silence INTEGER NOT NULL DEFAULT 0)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS buddy_push_devices_id ON buddy_push_devices(id)");
  }
  register(id,{deviceToken,silence}) {
    if(typeof deviceToken!=="string"||!/^[a-f0-9]{32,256}$/i.test(deviceToken)||typeof silence!=="boolean")return 400;
    this.sql.exec("INSERT OR REPLACE INTO buddy_push_devices VALUES (?,?,?)",deviceToken.toLowerCase(),id,Number(silence));return 200;
  }
  async authorization(){
    if(this.jwt&&Date.now()-this.jwt.time<45*60*1000)return this.jwt.value;
    const key=await crypto.subtle.importKey("pkcs8",Uint8Array.from(atob(this.env.APNS_PRIVATE_KEY.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"")),c=>c.charCodeAt(0)),{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
    const value=encode({alg:"ES256",kid:this.env.APNS_KEY_ID})+"."+encode({iss:this.env.APNS_TEAM_ID,iat:Math.floor(Date.now()/1000)});
    const signed=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,encoder.encode(value));
    this.jwt={value:value+"."+b64url(new Uint8Array(signed)),time:Date.now()};return this.jwt.value;
  }
  notify(ids,event,{invite=false}={}){
    if(!pushConfigured(this.env)||!ids.length)return;
    const devices=ids.flatMap(id=>this.sql.exec("SELECT token,silence FROM buddy_push_devices WHERE id=?",id).toArray().filter(device=>{
      // With off-slope silence enabled, a fresh physical resort presence is required.
      return !invite||!device.silence||this.sql.exec("SELECT 1 FROM resort_presence WHERE id=? AND time>?",id,Date.now()/1000-90).toArray().length;
    }));
    if(!devices.length)return;
    const send=async()=>{
      const auth=await this.authorization();
      await Promise.allSettled(devices.map(async({token})=>{
        const response=await fetch("https://api.push.apple.com/3/device/"+token,{method:"POST",headers:{
          authorization:"bearer "+auth,"apns-topic":"com.epioneer.slopebuddy","apns-push-type":"alert","apns-priority":"10",
          "apns-expiration":String(Math.floor(Date.now()/1000)+(event.kind==="invite"?3600:300)),
          "apns-collapse-id":event.id,"content-type":"application/json"
        },body:JSON.stringify({aps:{alert:{title:event.title,body:event.body},sound:"default"},kind:event.kind,incident:event.id})});
        if(response.status===410)this.sql.exec("DELETE FROM buddy_push_devices WHERE token=?",token);
        if(!response.ok)console.warn("Buddy push APNs status",response.status);
      }));
    };
    // Do not make session membership or safety changes depend on notification delivery.
    const task=send().catch(()=>console.warn("Buddy push delivery unavailable"));
    this.state.waitUntil?.(task);
  }
}
