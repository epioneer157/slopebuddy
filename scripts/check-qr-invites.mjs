import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const ui=read('ios/WebBridge/native.js');
const swift=read('ios/SlopeBuddy/PrototypeView.swift');
const service=read('ios/SlopeBuddy/Buddies.swift');
const app=read('ios/SlopeBuddy/SlopeBuddyApp.swift');
const config=read('ios/project.yml');
const route=read('ios/SlopeBuddy/BuddyInviteRoute.swift');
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
assert.match(swift,/appStoreURL = BuddyInviteRoute\.appInviteURL/);
assert.match(route,/appInviteURL = URL\(string: "https:\/\/slope-buddy\.com\/app"\)/);
assert.match(swift,/case "storeQR":[\s\S]*?makeQR\(Self\.appStoreURL\.absoluteString\)/);
assert.match(swift,/case "storeShare":[\s\S]*?shareInvitation\(Self\.appStoreURL,/);
assert.match(swift,/case "inviteQR", "inviteShare":[\s\S]*?buddies\.inviteQRCodeURL[\s\S]*?makeQR\(url\.absoluteString\)[\s\S]*?buddies\.inviteLink[\s\S]*?shareInvitation\(shared\?\.url \?\? url,/);
assert.match(swift,/UIActivityViewController\(activityItems: \[message, url\]/);
assert.match(swift,/popover\.sourceView = presenter\.view/);
assert.match(service,/var inviteQRCodeURL: URL\?[\s\S]*?BuddyInviteRoute\.inviteURL\(code: code, direct: true\)/);
assert.match(service,/inviteLink = BuddyInviteRoute\.inviteURL\(code: response\.code, direct: false\)/);
assert.match(service,/if joinOnOpen \{[\s\S]*?request\("accept"[\s\S]*?apply\(result\)[\s\S]*?discard\(\)/);
assert.match(app,/\.onOpenURL[\s\S]*?BuddyInviteRoute\.parse\(url\)/);
assert.match(route,/url\.scheme == "slopebuddy"[\s\S]*?url\.host == "invite"/);
assert.match(config,/CFBundleURLSchemes: \[slopebuddy\]/);
assert.match(config,/com\.apple\.developer\.associated-domains: \[applinks:slope-buddy\.com, applinks:slopebuddy-sessions\.epioneer-6a2\.workers\.dev\]/);
assert.match(route,/publicHost = "slope-buddy\.com"/);
assert.match(route,/legacyHost = "slopebuddy-sessions\.epioneer-6a2\.workers\.dev"/);
assert.match(route,/url\.host == publicHost && \["\/join", "\/join\/qr"\]\.contains\(url\.path\)/);
assert.match(route,/validCode\(code\)[\s\S]*?BuddyInviteRoute\(code: code, direct: url\.path == "\/join\/qr"\)/);
assert.match(read('buddy-service/worker.mjs'),/apple-app-site-association[\s\S]*?APPLE_APP_ID_PREFIX[\s\S]*?paths:\["\/join"\]/);
assert.match(read('app.js'),/const tab=invitation\?'Buddies'/);
const page=shared.slice(shared.indexOf('export function invitationPage()'));
assert.match(page,/Join in SlopeBuddy/);
assert.match(page,/confirm=1/);
assert.doesNotMatch(page,/apple-itunes-app/);
assert.match(route,/BuddyInviteRoute\(code: code, direct: !confirm\)/);
assert.match(app,/SlopeInvitation\(code: route.code, direct: route.direct\)/);
assert.match(swift,/openBuddyInvite\(invitation.code, direct: invitation.direct\)/);
assert.match(swift,/if !foreground \{ inviteDestinationOnActivation = true \}[\s\S]*?openSessionOnResume = false[\s\S]*?showingInvitation = true/);
assert.match(swift,/if inviteDestinationOnActivation \{[\s\S]*?inviteDestinationOnActivation = false[\s\S]*?openSessionOnResume = false[\s\S]*?showingInvitation = true[\s\S]*?openSessionOnResume = !showingInvitation/);
assert.match(swift,/openBuddyInvite\(code, direct: buddies.joinOnOpen\)/);
assert.match(page,/https:\/\/apps\.apple\.com\/app\/id6846233511/);
assert.doesNotMatch(page,/Scan QR|Copy code|paste/);
const landingScript=page.match(/<script>([\s\S]*?)<\/script>/)[1];
const code='11111111-1111-1111-1111-111111111111.22222222-2222-2222-2222-222222222222';
for(const [fragment,expectedName] of [[code,null],[code+'~Amy%20R.','Amy R.'],[code+'~%3Cimg%20src=x%3E','<img src=x>']]){
  const anchor={hidden:true},message={textContent:''};
  vm.runInNewContext(landingScript,{location:{hash:'#'+fragment},document:{querySelector:id=>id==='#open'?anchor:message}});
  assert.equal(anchor.hidden,false);
  assert.equal(anchor.href,'slopebuddy://invite?code='+encodeURIComponent(code)+'&confirm=1');
  assert.equal(message.textContent,expectedName?expectedName+' invited you to be Buddies in SlopeBuddy.':'');
}
console.log('Verified four invitation buttons, QR/share routes, native share sheet and no in-app scanning.');

const recorderGrace=read('ios/SlopeBuddy/Recorder.swift');
assert.match(ui,/const resort=native\?\.inviteResort\?\.key\|\|native\?\.inviteResort\?\.name/);
assert.match(swift,/inviteResort: recorder\.inviteResort/);
assert.match(swift,/guard !invitees\.isEmpty, let resort = recorder\.inviteResort/);
assert.match(recorderGrace,/guard let startResort else \{ return false \}/);
assert.match(recorderGrace,/recordingDeparture\.observe\(fix, resort: resort\)/);
assert.match(swift,/else if self\.sharing \{ self\.buddies\.stopSharing\(\) \}/);
console.log('Verified separate invite-resort grace routing and unchanged strict recording start/location sharing.');



const previewPage=read('buddy-service/worker.mjs');
const previewScript=previewPage.match(/<script>([\s\S]*?)<\/script>/)[1].replace('${direct?0:1}','0');
for(const [hash,search,expected] of [['#'+code,'',true],['','?code='+code,true],['#'+code,'?code='+code,true],['#bad','?code='+code,false],['','',false]]){
  const anchor={hidden:true};let cleaned=false;
  vm.runInNewContext(previewScript,{URLSearchParams,encodeURIComponent,location:{hash,search,pathname:'/join/qr'},history:{replaceState(){cleaned=true}},document:{getElementById:()=>anchor}});
  assert.equal(anchor.hidden,!expected);
  if(expected)assert.equal(anchor.href,'slopebuddy-plus://invite?code='+encodeURIComponent(code)+'&confirm=0');
  if(search)assert(cleaned,'remove short-lived QR token from browser query');
}
assert.match(app,/\.onContinueUserActivity\(NSUserActivityTypeBrowsingWeb\)/);
assert.match(swift,/inviteTask == nil && buddies.pendingCode == nil/);
assert.match(route,/url.queryItems = \[URLQueryItem\(name: "code", value: code\)\]/);
assert.match(service,/Buddy invitation accepted/);
assert.match(shared,/this.plus&&body.direct===true\?600:14\*86400/);
console.log('Verified preview QR fragment loss, native fallback, duplicate lifecycle event protection, and expiring QR token.');
