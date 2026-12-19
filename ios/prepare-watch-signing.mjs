import {createHash, createPrivateKey, sign} from "node:crypto";
import {readFile, writeFile, mkdir} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {join} from "node:path";

const [directory, phoneProfile, profilesDirectory, overrides, exportOptions] = process.argv.slice(2);
if (!directory || !phoneProfile || !profilesDirectory || !overrides || !exportOptions) {
  throw Error("Pass the signing directory, phone profile, profile install directory, build settings and export options");
}

const key = createPrivateKey(process.env.KEY_P8);
function token() {
  const now = Math.floor(Date.now() / 1000);
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({alg:"ES256", kid:process.env.KEY_ID, typ:"JWT"});
  const claims = encode({iss:process.env.ISSUER, iat:now, exp:now + 600, aud:"appstoreconnect-v1"});
  const message = header + "." + claims;
  return message + "." + sign("sha256", Buffer.from(message), {key, dsaEncoding:"ieee-p1363"}).toString("base64url");
}

async function request(path, body) {
  const response = await fetch("https://api.appstoreconnect.apple.com/v1/" + path, {
    method:body ? "POST" : "GET",
    ...(body ? {body:JSON.stringify(body)} : {}),
    headers: {Authorization:"Bearer " + token(), "Content-Type":"application/json"},
    signal: AbortSignal.timeout(20000)
  });
  const payload = await response.json();
  if (!response.ok) {
    throw Error(path + " returned " + response.status + ": " +
      (payload.errors ?? []).map(error => error.code + " " + error.detail).join(" | "));
  }
  return payload.data;
}

const fingerprint = bytes => createHash("sha1").update(bytes).digest("hex").toUpperCase();
async function installProfile(file, bundleID, requiresAppGroup = false) {
  const plist = join(directory, bundleID + ".plist");
  execFileSync("security", ["cms", "-D", "-i", file, "-o", plist]);
  const read = (path, type = "raw") => execFileSync("plutil",
    ["-extract", path, type, "-o", "-", plist], {encoding:"utf8"}).trim();
  const appID = read("Entitlements.application-identifier");
  if (appID !== process.env.TEAM + "." + bundleID) throw Error("Wrong profile for " + bundleID);
  if (Date.parse(read("ExpirationDate")) <= Date.now()) throw Error("Expired profile for " + bundleID);
  if (requiresAppGroup) {
    const entitlements = read("Entitlements", "json");
    const groups = JSON.parse(entitlements)["com.apple.security.application-groups"];
    if (!groups?.includes("group.com.epioneer.slopebuddy.watch")) {
      throw Error(bundleID + " is missing its SlopeBuddy Watch App Group assignment");
    }
  }
  const uuid = read("UUID");
  const certificate = fingerprint(Buffer.from(read("DeveloperCertificates.0"), "base64"));
  await writeFile(join(profilesDirectory, uuid + ".mobileprovision"), await readFile(file), {mode:0o600});
  return {uuid, certificate};
}

await mkdir(profilesDirectory, {recursive:true});
const phoneID = "com.epioneer.slopebuddy";
// Preserve the existing distribution certificate and Watch profiles. If the
// iPhone profile lacks Associated Domains, enable only that capability and
// issue a separate App Store profile; never revoke or delete credentials.
const phonePlist = join(directory, "original-phone.plist");
execFileSync("security", ["cms", "-D", "-i", phoneProfile, "-o", phonePlist]);
function profileValue(file, path, type="raw") {
  return execFileSync("plutil", ["-extract",path,type,"-o","-",file],{encoding:"utf8"}).trim();
}
const originalEntitlements = JSON.parse(profileValue(phonePlist,"Entitlements","json"));
const hasAssociatedDomains = entitlements => {
  const value = entitlements["com.apple.developer.associated-domains"];
  return Array.isArray(value) ? value.includes("*") || value.includes("applinks:slopebuddy-sessions.epioneer-6a2.workers.dev") : value === "*";
};
if (!hasAssociatedDomains(originalEntitlements)) {
  const identifiers = await request("bundleIds?" + new URLSearchParams({"filter[identifier]":phoneID,"limit":"200"}));
  const exact = identifiers.filter(item=>item.attributes.identifier===phoneID);
  const ios = exact.filter(item=>item.attributes.platform==="IOS" || item.attributes.platform==="UNIVERSAL");
  const matches = ios.length===1 ? ios : exact;
  let bundle = matches.length===1 ? matches[0] : null;
  if (!bundle) {
    // Resolve the bundle through the existing phone profile if the identifier
    // search is ambiguous or the API omits a platform.
    const oldName = profileValue(phonePlist,"Name");
    const oldUUID = profileValue(phonePlist,"UUID");
    const existing = await request("profiles?" + new URLSearchParams({"filter[name]":oldName,"limit":"200"}));
    const old = existing.find(p=>p.attributes.uuid?.toLowerCase()===oldUUID.toLowerCase());
    if (old) bundle = await request("profiles/"+old.id+"/bundleId");
  }
  if (bundle?.attributes.identifier!==phoneID) throw Error("Unable to resolve the exact SlopeBuddy iPhone bundle ID; exact matches "+exact.length+", iOS matches "+ios.length);
  const capabilities = await request("bundleIds/"+bundle.id+"/bundleIdCapabilities");
  if (!capabilities.some(c=>c.attributes.capabilityType==="ASSOCIATED_DOMAINS")) {
    await request("bundleIdCapabilities",{data:{type:"bundleIdCapabilities",
      attributes:{capabilityType:"ASSOCIATED_DOMAINS"},
      relationships:{bundleId:{data:{type:"bundleIds",id:bundle.id}}}}});
    console.error("Enabled Associated Domains for SlopeBuddy.");
  }
  const oldFingerprint = fingerprint(Buffer.from(profileValue(phonePlist,"DeveloperCertificates.0"),"base64"));
  const name = "SlopeBuddy Universal Links App Store";
  const profiles = await request("profiles?" + new URLSearchParams({"filter[name]":name,"filter[profileState]":"ACTIVE"}));
  let profile = profiles.find(p=>p.attributes.name===name && p.attributes.profileType==="IOS_APP_STORE");
  if (!profile) {
    const certificates = await request("certificates?limit=200");
    const certificate = certificates.find(c=>c.attributes.certificateContent &&
      fingerprint(Buffer.from(c.attributes.certificateContent,"base64"))===oldFingerprint);
    if (!certificate) throw Error("Cannot find the existing SlopeBuddy distribution certificate");
    profile = await request("profiles",{data:{type:"profiles",attributes:{name,profileType:"IOS_APP_STORE"},
      relationships:{bundleId:{data:{type:"bundleIds",id:bundle.id}},certificates:{data:[{type:"certificates",id:certificate.id}]}}}});
  }
  const candidate = join(directory,"universal-links.mobileprovision");
  await writeFile(candidate,Buffer.from(profile.attributes.profileContent,"base64"),{mode:0o600});
  const candidatePlist = join(directory,"universal-links.plist");
  execFileSync("security", ["cms","-D","-i",candidate,"-o",candidatePlist]);
  const entitlements = JSON.parse(profileValue(candidatePlist,"Entitlements","json"));
  if (!hasAssociatedDomains(entitlements) ||
      (originalEntitlements["aps-environment"]==="production" && entitlements["aps-environment"]!=="production") ||
      fingerprint(Buffer.from(profileValue(candidatePlist,"DeveloperCertificates.0"),"base64"))!==oldFingerprint)
    throw Error("Universal Links profile missing required entitlements or existing certificate");
  await writeFile(phoneProfile,await readFile(candidate),{mode:0o600});
  console.error("Verified iPhone distribution profile for Associated Domains.");
}
const phone = await installProfile(phoneProfile, phoneID);
const targets = [
  ["WATCH_APP_PROFILE", phoneID + ".watchkitapp", "SlopeBuddy Watch App Store"],
  ["WATCH_WIDGETS_PROFILE", phoneID + ".watchkitapp.widgets", "SlopeBuddy Watch Complications App Store"]
];
let settings = "PHONE_APP_PROFILE = " + phone.uuid + "\n";
const plistBuddy = (...args) => execFileSync("/usr/libexec/PlistBuddy", [...args, exportOptions]);
plistBuddy("-c", "Add :provisioningProfiles dict");
plistBuddy("-c", "Add :provisioningProfiles:" + phoneID + " string " + phone.uuid);
for (const [setting, bundleID, name] of targets) {
  const profiles = await request("profiles?" + new URLSearchParams({
    "filter[name]":name, "filter[profileState]":"ACTIVE"
  }));
  const matches = profiles.filter(item => item.attributes.name === name);
  if (matches.length !== 1) throw Error("Expected one active distribution profile named " + name);
  const [profile] = matches;
  const file = join(directory, bundleID + ".mobileprovision");
  await writeFile(file, Buffer.from(profile.attributes.profileContent, "base64"), {mode:0o600});
  const saved = await installProfile(file, bundleID, true);
  if (saved.certificate !== phone.certificate) throw Error("Mismatched distribution certificate for " + bundleID);
  settings += setting + " = " + saved.uuid + "\n";
  plistBuddy("-c", "Add :provisioningProfiles:" + bundleID + " string " + saved.uuid);
}
await writeFile(overrides, settings, {mode:0o600});
console.log(phone.certificate);
