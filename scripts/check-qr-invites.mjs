import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const ui = readFileSync(new URL('../ios/WebBridge/native.js',import.meta.url),'utf8');
const swift = readFileSync(new URL('../ios/SlopeBuddy/PrototypeView.swift',import.meta.url),'utf8');
const service = readFileSync(new URL('../ios/SlopeBuddy/Buddies.swift',import.meta.url),'utf8');
const app = readFileSync(new URL('../ios/SlopeBuddy/SlopeBuddyApp.swift',import.meta.url),'utf8');
const config = readFileSync(new URL('../ios/project.yml',import.meta.url),'utf8');
let state=[], cursor=0, calls=[];
const context = vm.createContext({
  h:(type,props,...children)=>({type,props,children}),
  CloseButton:'close',
  nativeCommand:(...args)=>calls.push(args),
  React:{
    Fragment:'fragment',
    useRef:()=>({current:{showModal(){},close(){}}}),
    useLayoutEffect:fn=>fn(),
    useState(initial){ const i=cursor++; if (!(i in state)) state[i]=initial; return [state[i],v=>state[i]=v]; }
  }
});
vm.runInContext(ui.slice(ui.indexOf('function AddBuddySheet('),ui.indexOf('function canInviteBuddies(')),context);
const render=buddy=>{cursor=0;return context.AddBuddySheet({buddy:{configured:true,...buddy},name:'John',onClose:()=>calls.push(['close'])});};
const all=(node,type)=>!node||typeof node!=='object'?[]:[...(node.type===type?[node]:[]),...node.children.flatMap(child=>all(child,type))];
const initial=render({});
const buttons=all(initial,'button');
assert.equal(buttons[0].children[0],'QR Invite');
assert.equal(buttons[1].children[0],'App Store Invite');
assert.equal(buttons[0].props.className,'hot');
assert.equal(buttons[1].props.className,'hot');
assert.equal(buttons.some(b=>b.children.includes('Create Invite QR')),false);
buttons[0].props.onClick();
assert.deepEqual(calls,[['inviteQR']]);
const buddyModal=render({qrCode:'abc'});
assert.equal(buddyModal.props['aria-label'],'QR Invite');
assert.equal(all(buddyModal,'img')[0].props.src,'data:image/png;base64,abc');
state=[];calls=[];
all(render({}),'button')[1].props.onClick();
assert.deepEqual(calls,[['storeQR']]);
assert.equal(render({qrCode:'xyz'}).props['aria-label'],'App Store Invite');
state=[];calls=[];
all(render({}),'button')[2].props.onClick();
assert.deepEqual(calls,[['close'],['scanBuddyQR']]);
assert.match(swift,/case "storeQR":[\s\S]*?makeQR\("https:\/\/apps\.apple\.com\/app\/id6846233511"\)/);
assert.match(swift,/case "inviteQR":[\s\S]*?buddies\.inviteQRCodeURL[\s\S]*?makeQR\(url\.absoluteString\)/);
assert.match(swift,/func dataScanner\([\s\S]*?openBuddyInvite\(code, direct: true\)/);
assert.match(service,/var inviteQRCodeURL: URL\?[\s\S]*?url\.scheme = "slopebuddy"[\s\S]*?url\.host = "invite"[\s\S]*?URLQueryItem\(name: "code", value: code\)/);
assert.match(service,/if joinOnOpen \{[\s\S]*?request\("accept"[\s\S]*?apply\(result\)[\s\S]*?discard\(\)/);
assert.match(app,/\.onOpenURL[\s\S]*?url\.scheme == "slopebuddy"[\s\S]*?url\.host == "invite"/);
assert.match(config,/CFBundleURLSchemes: \[slopebuddy\]/);
console.log('QR invitation UI and native route checks passed.');
