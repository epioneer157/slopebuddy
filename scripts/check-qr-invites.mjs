import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const ui=read('ios/WebBridge/native.js');
const swift=read('ios/SlopeBuddy/PrototypeView.swift');
const service=read('ios/SlopeBuddy/Buddies.swift');
const app=read('ios/SlopeBuddy/SlopeBuddyApp.swift');
const config=read('ios/project.yml');
const css=read('ios/WebBridge/native.css');
const shared=read('buddy-service/friends.mjs');
let state=[],cursor=0,calls=[];
const context=vm.createContext({
  h:(type,props,...children)=>({type,props,children}),
  CloseButton:'close',
  icon:name=>({type:'icon',props:{name},children:[]}),
  nativeCommand:(...args)=>calls.push(args),
  React:{
    useRef:()=>({current:{showModal(){},close(){}}}),
    useLayoutEffect:fn=>fn(),
    useState(initial){const i=cursor++;if(!(i in state))state[i]=initial;return [state[i],v=>state[i]=v];}
  }
});
const sheet=ui.slice(ui.indexOf('function AddBuddySheet('),ui.indexOf('function canInviteBuddies('));
vm.runInContext(sheet,context);
const render=(buddy={},name='John')=>{cursor=0;return context.AddBuddySheet({buddy:{configured:true,...buddy},name,onClose:()=>calls.push(['close'])});};
const all=(node,type)=>!node||typeof node!=='object'?[]:[...(node.type===type?[node]:[]),...node.children.flatMap(child=>all(child,type))];
const buttons=all(render(),'button');
assert.equal(buttons.length,4);
assert.deepEqual(buttons.map(b=>b.props['aria-label']),['QR Buddy Invite','QR App Invite','Share Buddy Invite','Share App Invite']);
assert.deepEqual(buttons.map(b=>b.children[0].props.name),['qr','qr','share','share']);
assert.ok(buttons.every(b=>b.props.className==='hot'));
assert.equal(all(render(),'input').length,0);
assert.match(css,/\.buddy-invite-grid\s*\{[^}]*grid-template-columns:repeat\(2,/);
for(const [i,action] of ['inviteQR','storeQR','inviteShare','storeShare'].entries()){
  state=[];calls=[];
  all(render(),'button')[i].props.onClick();
  assert.deepEqual(calls,[[action]]);
  if(i<2){
    const modal=render({qrCode:'abc'});
    assert.equal(modal.props['aria-label'],i===0?'Buddy Invite':'App Invite');
    assert.equal(all(modal,'img')[0].props.src,'data:image/png;base64,abc');
    assert.equal(all(modal,'button').length,0);
  }
}
state=[];
assert.deepEqual(all(render({},''),'button').map(b=>b.props.disabled),[true,false,true,false]);
assert.doesNotMatch(sheet,/Scan QR|Create Invite QR|Open invite|Invite link or code|Share invite/);
assert.doesNotMatch(swift,/DataScannerViewController|scanBuddyQR|VisionKit/);
assert.doesNotMatch(config,/NSCameraUsageDescription/);
assert.match(swift,/appStoreURL = URL\(string: "https:\/\/apps\.apple\.com\/app\/id6846233511"\)/);
assert.match(swift,/case "storeQR":[\s\S]*?makeQR\(Self\.appStoreURL\.absoluteString\)/);
assert.match(swift,/case "storeShare":[\s\S]*?shareInvitation\(Self\.appStoreURL,/);
assert.match(swift,/case "inviteQR", "inviteShare":[\s\S]*?buddies\.inviteQRCodeURL[\s\S]*?makeQR\(url\.absoluteString\)[\s\S]*?buddies\.inviteLink[\s\S]*?shareInvitation\(url,/);
assert.match(swift,/UIActivityViewController\(activityItems: \[message, url\]/);
assert.match(swift,/popover\.sourceView = presenter\.view/);
assert.match(service,/var inviteQRCodeURL: URL\?[\s\S]*?url\.scheme = "slopebuddy"[\s\S]*?url\.host = "invite"[\s\S]*?URLQueryItem\(name: "code", value: code\)/);
assert.match(service,/if joinOnOpen \{[\s\S]*?request\("accept"[\s\S]*?apply\(result\)[\s\S]*?discard\(\)/);
assert.match(app,/\.onOpenURL[\s\S]*?url\.scheme == "slopebuddy"[\s\S]*?url\.host == "invite"/);
assert.match(config,/CFBundleURLSchemes: \[slopebuddy\]/);
const page=shared.slice(shared.indexOf('export function invitationPage()'));
assert.match(page,/Join in SlopeBuddy/);
assert.match(page,/https:\/\/apps\.apple\.com\/app\/id6846233511/);
assert.doesNotMatch(page,/Scan QR|Copy code|paste/);
console.log('Verified four invitation buttons, QR/share routes, native share sheet and no in-app scanning.');
