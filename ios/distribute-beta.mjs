import {createPrivateKey, sign} from "node:crypto";
import {setTimeout as wait} from "node:timers/promises";

const buildNumber = process.argv[2];
const internalOnly = process.argv.includes("--internal-only");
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
// App Store Connect may take longer than eight minutes to process a signed beta.
const processingAttempts=internalOnly?450:18;
for(let attempt=0;attempt<processingAttempts;attempt++){
  const query = new URLSearchParams({"filter[app]":app,"filter[version]":buildNumber,include:"buildBetaDetail"});
  const result=requireOK(await request("builds?"+query),"Read build");
  build=result.data[0];
  if(build?.attributes.processingState==="VALID")break;
  if(build && ["FAILED","INVALID"].includes(build.attributes.processingState))throw Error("Apple could not process the build");
  if(attempt+1<processingAttempts)await wait(8000);
}
if(build?.attributes.processingState!=="VALID")throw Error("Apple is still processing build "+buildNumber);
const restrictedBuild=build.attributes.buildAudienceType==="INTERNAL_ONLY";
if(process.argv.includes("--require-internal")){
  if(!restrictedBuild)throw Error("Build must be restricted to internal TestFlight.");
  console.log("Verified internal-only audience for build "+buildNumber+".");
}
// Apple paginates group-build relationships. The first page may omit a successfully assigned build.
async function groupIncludesBuild(group,buildId) {
  let path="betaGroups/"+group+"/relationships/builds?limit=200";
  const visited=new Set();
  while(path){
    if(visited.has(path))throw Error("Circular beta group pagination");
    visited.add(path);
    const page=requireOK(await request(path),"Read group builds");
    if(page.data.some(entry=>entry.id===buildId))return true;
    if(!page.links?.next)return false;
    const next=new URL(page.links.next,"https://api.appstoreconnect.apple.com/v1/");
    if(next.origin!=="https://api.appstoreconnect.apple.com"||!next.pathname.startsWith("/v1/"))
      throw Error("Unexpected beta group pagination URL");
    path=next.pathname.slice(4)+next.search;
  }
  return false;
}

async function assign(group) {
  const path="betaGroups/"+group+"/relationships/builds";
  // Never assign a restricted build to any external group.
  if(restrictedBuild||internalOnly||process.argv.includes("--require-internal")){
    const detail=requireOK(await request("betaGroups/"+group),"Read group audience").data;
    if(detail.attributes.isInternalGroup!==true)throw Error("Refusing to assign an internal build to a non-internal group");
  }
  const relationship="builds/"+build.id+"/relationships/betaGroups";
  const payload={data:[{type:"betaGroups",id:group}]};
  const maxAttempts=internalOnly?30:6;
  let assigned;
  for(let attempt=0;attempt<maxAttempts;attempt++){
    if(await groupIncludesBuild(group,build.id))return;
    assigned=await request(relationship,payload);
    // Some internal-only builds require the documented group-side endpoint.
    if(assigned.status===404)assigned=await request(path,{data:[{type:"builds",id:build.id}]});
    if(await groupIncludesBuild(group,build.id))return;
    if(!assigned.ok&&![404,409,429,500,502,503,504].includes(assigned.status))requireOK(assigned,"Assign build");
    if(attempt+1<maxAttempts)await wait(10000);
  }
  if(assigned&&!assigned.ok)requireOK(assigned,"Assign build");
  throw Error("Group assignment was not confirmed for build "+buildNumber);
}
await assign(fieldTest);
console.log("Verified build "+buildNumber+" in SlopeBuddy Field Test.");
const notes=requireOK(await request("builds/"+build.id+"/betaBuildLocalizations"),"Read test notes");
const internalNotes="SlopeBuddy opens on Session. Start recording and check that speed and stats appear there. In Runs, open a current or saved session to see the map and run grid. Open a saved recording and tap Delete session to check the confirmation warning. Open Slope & Lift Names and select individual lifts. Verify each checkbox shows and hides its black line and name together, and that selections survive reopening the app. Test the orange Buddies map button and photo selection. In Add buddies, verify the four orange Buddy Invite and App Invite buttons in two rows (QR and share). Scan the Buddy Invite QR with another iPhone’s Camera and tap the link; verify SlopeBuddy opens and both users appear in each other’s Buddies lists without an extra acceptance screen. Check that the two share buttons open the iOS share sheet and that both App Invite actions point directly to the listing (available after publication). In Profile, turn on Silence invites when not at the slopes, confirm the setting persists, and check that pending invitations remain available in Buddies. With three updated devices, accept an invitation from a solo skier while already in a Buddy Session; everyone should remain in the existing session.";
const whatToTest=process.argv.includes("--plus-preview") ? "PLUS BETA: separate buddy service and local data. Runs > open a saved or sample session: confirm original full mountain map and all runs are visible; tap Watch replay, then Done to restore the overview. Verify smooth camera heading while skier turns. Cinematic replay: Cinema/Follow/Flyover/Overhead, 1x–10x, full day or individual run, colored trails and recorded counters. Switch to Classic and back. Export a 15-second video; use Buddies > Share my route file and Add buddy route with mutually shared same-resort overlapping recordings. Never share routes without consent. Runs > Stats > season/lifetime, personal bests, share recap. Runs > Offline maps > download a resort, try in airplane mode, remove it. On two beta devices connect with beta-only buddy QR/link and join a session at a resort; opt in to leaderboard totals then stop sharing. Avatar purchases and push notifications are intentionally disabled. No subscription or paywall. Reinstall the prior internal build to return to production." : (internalOnly||restrictedBuild) ? internalNotes : "In Buddies, add a friend with a one-time invitation, verify the saved group, and try live locations during a ski session.";
if(!notes.data.some(entry=>entry.attributes.locale.toLowerCase()==="en-us")){
  requireOK(await request("betaBuildLocalizations",{data:{type:"betaBuildLocalizations",attributes:{locale:"en-US",whatsNew:whatToTest},relationships:{build:{data:{type:"builds",id:build.id}}}}}),"Set beta test notes");
}
if(restrictedBuild||internalOnly) process.exit(0);
await assign(friends);
console.log("Verified build "+buildNumber+" in SlopeBuddy Friends.");
let detail=requireOK(await request("builds/"+build.id+"/buildBetaDetail"),"Read beta status").data;
if(detail.attributes.externalBuildState==="READY_FOR_BETA_SUBMISSION"){
  const submission=await request("betaAppReviewSubmissions",{data:{type:"betaAppReviewSubmissions",relationships:{build:{data:{type:"builds",id:build.id}}}}});
  if(!submission.ok) console.log("Beta review response "+submission.status+": "+(submission.data?.errors??[]).map(e=>e.code+": "+e.detail).join("; "));
  detail=requireOK(await request("builds/"+build.id+"/buildBetaDetail"),"Read updated beta status").data;
}
console.log("External TestFlight status: "+detail.attributes.externalBuildState);

