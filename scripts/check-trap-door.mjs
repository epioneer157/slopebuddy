// Exercise the actual Trap Door component with a deterministic React/bridge harness.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const slots=[], effects=[], requests=[];
let cursor=0, nextTimer=0;
const timers=new Map();
const React={
  Fragment:Symbol('fragment'),
  createElement:(tag,props,...children)=>({tag,props:props||{},children}),
  useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return [slots[i],v=>slots[i]=typeof v==='function'?v(slots[i]):v]},
  useRef(initial){const i=cursor++;return slots[i]??(slots[i]={current:initial})},
  useEffect(fn,deps){const i=cursor++;const old=slots[i];if(!old||deps.some((v,j)=>v!==old.deps[j]))effects.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:fn()}})}
};
const ctx=vm.createContext({React,window:{},nativeCommand:(action,text,fields)=>requests.push({action,text,...fields}),
  setTimeout:fn=>{const i=++nextTimer;timers.set(i,fn);return i},clearTimeout:i=>timers.delete(i)});
vm.runInContext(fs.readFileSync('ios/WebBridge/trap-door.js','utf8'),ctx);
const tool=ctx.window.SlopeInternal;
let native={trapDoor:{canSelect:false},mapLibraryRevision:''};
function walk(node,fn){if(!node||typeof node!=='object')return;fn(node);node.children?.forEach(child=>walk(child,fn))}
function render(){cursor=0;const tree=tool.ProfileTool({native});walk(tree,node=>{if(node.tag==='dialog')node.props.ref.current??={open:false,showModal(){this.open=true},close(){this.open=false;node.props.onClose()}}});while(effects.length)effects.shift()();return tree}
function find(tree,predicate){let match;walk(tree,node=>{if(!match&&predicate(node))match=node});return match}
let tree=render();
find(tree,n=>n.tag==='button'&&n.children.includes('Trap Door')).props.onClick();
tree=render();assert.equal(requests.at(-1).action,'trapDoorSearch');
let input=find(tree,n=>n.tag==='input');assert.notEqual(input.props.disabled,true,'Search remains usable when selection is blocked');
input.props.onChange({target:{value:'Big'}});tree=render();const stale=requests.at(-1);
find(tree,n=>n.tag==='input').props.onChange({target:{value:'Big Sky'}});tree=render();const current=requests.at(-1);
assert.equal(current.text,'Big Sky');
tool.receiveSearch(stale.request,[{index:1,name:'Stale',detail:'',approved:false}]);
tree=render();assert.ok(!find(tree,n=>n.children.includes('Stale')));
tool.receiveSearch(current.request,[{index:4025,name:'Big Sky Resort',detail:'MT',approved:true}]);
tree=render();let result=find(tree,n=>n.tag==='button'&&n.props.key===4025);
assert.ok(result);assert.equal(result.props.disabled,true);
native={...native,trapDoor:{canSelect:true}};tree=render();
result=find(tree,n=>n.tag==='button'&&n.props.key===4025);assert.equal(result.props.disabled,false);
result.props.onClick();assert.equal(requests.at(-1).action,'trapDoorSelect');assert.equal(requests.at(-1).text,'4025');
tree=render();find(tree,n=>n.tag==='button'&&n.children.includes('Trap Door')).props.onClick();tree=render();
const timeout=[...timers.values()].at(-1);assert.ok(timeout);timeout();tree=render();
const retry=find(tree,n=>n.tag==='button'&&n.children.includes('Retry'));assert.ok(retry);retry.props.onClick();tree=render();
tool.receiveSearch(requests.at(-1).request,[]);tree=render();assert.ok(find(tree,n=>n.children.includes('No matching resorts.')));
assert.ok(!fs.readFileSync('ios/WebBridge/trap-door.js','utf8').includes('fetch('));
console.log('Verified Trap Door input, native bridge, stale response rejection, selection, retry and empty results.');
