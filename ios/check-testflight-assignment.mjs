import {createPrivateKey, sign} from "node:crypto";
import {setTimeout as wait} from "node:timers/promises";

const buildNumber = "88";
const watchInternal = process.argv[3] === "--watch-internal";
if (!/^[0-9]+$/.test(buildNumber ?? "")) throw Error("A numeric build number is required");
const app = "6846233511";
const fieldTest = "875e4bd1-db98-4672-baaf-317869750737";
const friends = "33b7e666-ade1-4cdf-9c10-3e1bc9e2690a";
const key = createPrivateKey(process.env.ASC_PRIVATE_KEY);
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
function authenticate() {
  const now = Math.floor(Date.now()/1000);
  const header = encode({alg:"ES256",kid:process.env.ASC_KEY_ID,typ:"JWT"});
  const claims = encode({iss:process.env.ASC_ISSUER_ID,iat:now,exp:now+600,aud:"appstoreconnect-v1"});
  const message = header+"."+claims;
  return message+"."+sign("sha256",Buffer.from(message),{key,dsaEncoding:"ieee-p1363"}).toString("base64url");
}
async function request(path, body, method) {
  const response = await fetch("https://api.appstoreconnect.apple.com/v1/"+path,{
    method:method??(body===undefined?"GET":"POST"),
    headers:{Authorization:"Bearer "+authenticate(),"Content-Type":"application/json"},
    body:body===undefined?undefined:JSON.stringify(body),
    signal:AbortSignal.timeout(16000),
  });
  const data = response.status===204?null:await response.json();
  return {ok:response.ok,status:response.status,data};
}
function requireOK(result,label) {
  if(!result.ok)throw Error(label+" "+result.status+" "+(result.data?.errors??[]).map(e=>e.code+": "+e.detail).join("; "));
  return result.data;
}

const group=await request("betaGroups/"+fieldTest);
console.log("GROUP",group.status,JSON.stringify({name:group.data?.data?.attributes?.name,isInternalGroup:group.data?.data?.attributes?.isInternalGroup,hasAccessToAllBuilds:group.data?.data?.attributes?.hasAccessToAllBuilds}));
const query = new URLSearchParams({"filter[app]":app,"filter[version]":buildNumber,include:"buildBetaDetail"});
const result=await request("builds?"+query);
const build=result.data?.data?.[0];
console.log("BUILD",result.status,JSON.stringify({id:build?.id,version:build?.attributes?.version,expired:build?.attributes?.expired,processing:build?.attributes?.processingState,audience:build?.attributes?.buildAudienceType,detail:result.data?.included?.map(v=>v.attributes)}));
if(!build)process.exit(1);
for(const path of ["builds/"+build.id,"builds/"+build.id+"/relationships/betaGroups","betaGroups/"+fieldTest+"/relationships/builds","betaGroups/"+fieldTest+"/relationships/builds?limit=200"]){
  const r=await request(path); const data=r.data?.data; console.log("READ",path,r.status,JSON.stringify(Array.isArray(data)?{count:data.length,includesBuild:data.some(v=>v.id===build.id),includesGroup:data.some(v=>v.id===fieldTest),next:!!r.data?.links?.next}:data?{id:data.id,processing:data.attributes?.processingState}:r.data?.errors?.map(e=>({code:e.code,detail:e.detail}))));
}
