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
    method: body ? "POST" : "GET",
    headers: {Authorization:"Bearer " + token(), "Content-Type":"application/json"},
    body: body && JSON.stringify(body),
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
const phone = await installProfile(phoneProfile, phoneID);
const certificates = await request("certificates?limit=200");
const certificate = certificates.find(entry =>
  entry.attributes.certificateContent &&
  fingerprint(Buffer.from(entry.attributes.certificateContent, "base64")) === phone.certificate
);
if (!certificate) throw Error("The certificate used by the existing SlopeBuddy profile was not found in Apple Developer");

const targets = [
  ["WATCH_APP_PROFILE", phoneID + ".watchkitapp", "SlopeBuddy Watch App Store"],
  ["WATCH_WIDGETS_PROFILE", phoneID + ".watchkitapp.widgets", "SlopeBuddy Watch Complications App Store"]
];
let settings = "PHONE_APP_PROFILE = " + phone.uuid + "\n";
const plistBuddy = (...args) => execFileSync("/usr/libexec/PlistBuddy", [...args, exportOptions]);
plistBuddy("-c", "Add :provisioningProfiles dict");
plistBuddy("-c", "Add :provisioningProfiles:" + phoneID + " string " + phone.uuid);
for (const [setting, bundleID, name] of targets) {
  const bundleIDs = await request("bundleIds?" + new URLSearchParams({"filter[identifier]":bundleID}));
  const bundle = bundleIDs.find(item => item.attributes.identifier === bundleID);
  if (!bundle) throw Error("Register " + bundleID + " and assign its App Group in Apple Developer first");
  const profiles = await request("profiles?" + new URLSearchParams({
    "filter[name]":name, "filter[profileState]":"ACTIVE", include:"certificates"
  }));
  let profile = profiles.find(item => item.relationships?.certificates?.data?.some(cert => cert.id === certificate.id));
  if (!profile) {
    const link = (type, id) => ({type, id});
    profile = await request("profiles", {data:{
      type:"profiles", attributes:{name, profileType:"IOS_APP_STORE"},
      relationships:{
        bundleId:{data:link("bundleIds", bundle.id)},
        certificates:{data:[link("certificates", certificate.id)]}
      }
    }});
  }
  const file = join(directory, bundleID + ".mobileprovision");
  await writeFile(file, Buffer.from(profile.attributes.profileContent, "base64"), {mode:0o600});
  const saved = await installProfile(file, bundleID, true);
  if (saved.certificate !== phone.certificate) throw Error("Mismatched distribution certificate for " + bundleID);
  settings += setting + " = " + saved.uuid + "\n";
  plistBuddy("-c", "Add :provisioningProfiles:" + bundleID + " string " + saved.uuid);
}
await writeFile(overrides, settings, {mode:0o600});
console.log(phone.certificate);
