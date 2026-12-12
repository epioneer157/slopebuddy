import {createPrivateKey, sign} from "node:crypto";
import {setTimeout as wait} from "node:timers/promises";

const buildNumber = process.argv[2];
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
let build;
for(let attempt=0;attempt<(watchInternal ? 60 : 18);attempt++){
  const query = new URLSearchParams({"filter[app]":app,"filter[version]":buildNumber,include:"buildBetaDetail"});
  const result=requireOK(await request("builds?"+query),"Read build");
  build=result.data[0];
  if(build?.attributes.processingState==="VALID")break;
  if(build && ["FAILED","INVALID"].includes(build.attributes.processingState))throw Error("Apple could not process the build");
  if(attempt+1<(watchInternal ? 60 : 18))await wait(8000);
}
if(build?.attributes.processingState!=="VALID")throw Error("Apple is still processing build "+buildNumber);
async function assign(group) {
  const path="betaGroups/"+group+"/relationships/builds";
  const current=requireOK(await request(path),"Read group");
  if(!current.data.some(entry=>entry.id===build.id)){
    requireOK(await request(path,{data:[{type:"builds",id:build.id}]}),"Assign build");
  }
  const verified=requireOK(await request(path),"Verify group");
  if(!verified.data.some(entry=>entry.id===build.id))throw Error("Group assignment was not confirmed");
}
await assign(fieldTest);
console.log("Verified build "+buildNumber+" in SlopeBuddy Field Test.");
const notes=requireOK(await request("builds/"+build.id+"/betaBuildLocalizations"),"Read test notes");
const watchNotes = "On a downhill run, stop for over a minute, then continue downhill. Confirm it stays one run. Compare runs on Terrain Map and Official Trail Map in Runs and History, with the summit toward the top. With a buddy, pause recording and check that your pin stays visible. Use Stop Sharing to hide it and Share My Location to bring it back."
const whatToTest=watchInternal ? watchNotes : "In Buddies, add a friend and share the one-time link by email, text, or QR. On a second iPhone, join the group. On both devices, start a session with buddies and check Find Buddies on Terrain Map. End and start another ski session to verify the group persists. Remove a friend to verify that either member can disconnect.";
if(!notes.data.some(entry=>entry.attributes.locale.toLowerCase()==="en-us")){
  requireOK(await request("betaBuildLocalizations",{data:{type:"betaBuildLocalizations",attributes:{locale:"en-US",whatsNew:whatToTest},relationships:{build:{data:{type:"builds",id:build.id}}}}}),"Set beta test notes");
}
if (watchInternal) process.exit(0);
await assign(friends);
console.log("Verified build "+buildNumber+" in SlopeBuddy Friends.");
let detail=requireOK(await request("builds/"+build.id+"/buildBetaDetail"),"Read beta status").data;
if(detail.attributes.externalBuildState==="READY_FOR_BETA_SUBMISSION"){
  const submission=await request("betaAppReviewSubmissions",{data:{type:"betaAppReviewSubmissions",relationships:{build:{data:{type:"builds",id:build.id}}}}});
  if(!submission.ok) console.log("Beta review response "+submission.status+": "+(submission.data?.errors??[]).map(e=>e.code+": "+e.detail).join("; "));
  detail=requireOK(await request("builds/"+build.id+"/buildBetaDetail"),"Read updated beta status").data;
}
console.log("External TestFlight status: "+detail.attributes.externalBuildState);
