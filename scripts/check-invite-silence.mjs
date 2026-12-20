import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const requests=[];
const ctx=vm.createContext({
  window:{webkit:{messageHandlers:{slope:{postMessage:message=>requests.push(message)}}}},
  h:(tag,props,...children)=>({tag,props:props||{},children}),
  React:{useState:value=>[value,()=>{}],useEffect:()=>{}},
  title:value=>value,icon:value=>value
});
vm.runInContext(fs.readFileSync("ios/WebBridge/native.js","utf8"),ctx);
function find(tree,predicate){
  if(!tree||typeof tree!=="object")return;
  if(predicate(tree))return tree;
  for(const child of tree.children||[]){const result=find(child,predicate);if(result)return result}
}
function toggle(profile){
  const tree=ctx.NativeProfile({native:{profile}});
  const button=find(tree,node=>node.props?.role==="switch");
  assert.ok(button);
  assert.equal(button.children[0].children[0],"Silence invites when not at the slopes.");
  assert.equal(button.props["aria-checked"],!!profile.silenceInvitesOffSlopes);
  button.props.onClick();
  const message=requests.at(-1);
  assert.equal(message.action,"silenceInvitesOffSlopes");
  assert.equal(message.enabled,!profile.silenceInvitesOffSlopes);
}
toggle({});
toggle({silenceInvitesOffSlopes:true});
toggle({silenceInvitesOffSlopes:false});
const swift=fs.readFileSync("ios/SlopeBuddy/PrototypeView.swift","utf8");
assert.match(swift,/(?:UserDefaults\.standard|PreviewIsolation\.defaults)\.bool\(forKey: Self\.silenceInvitesKey\)/);
assert.match(swift,/(?:UserDefaults\.standard|PreviewIsolation\.defaults)\.set\(enabled, forKey: Self\.silenceInvitesKey\)/);
assert.match(swift,/activity: showInviteActivity/);
assert.match(swift,/buddies\.activity && \(!silenceInvitesOffSlopes \|\|\s*\(!recorder\.isVirtualResort && recorder\.startResort != nil\)\)/);
assert.match(swift,/roster: buddies\.roster/);
console.log("Verified profile toggle label, default state, both toggle commands, persistent native preference, real-resort activity gating and unfiltered invitations.");

