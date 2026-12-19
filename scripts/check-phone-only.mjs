import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read=path=>fs.readFileSync(path,'utf8');
const app=read('app.js');
const project=read('ios/project.yml');
const recorder=read('ios/SlopeBuddy/Recorder.swift');
const workflow=read('.github/workflows/slopebuddy-testflight.yml');
assert.doesNotMatch(project,/watchOS|WatchShared|SlopeBuddyWatch|WATCH_.*PROFILE/);
for (const path of ['ios/WatchApp','ios/WatchShared','ios/WatchWidgets','ios/SlopeBuddy/WatchReceiver.swift','ios/prepare-watch-signing.mjs']) {
  assert(!fs.existsSync(path),'Remove '+path+' from the phone-only source tree');
}
assert.doesNotMatch(recorder,/WatchReceiver|WatchTransfer|receiveWatchRecordings|recoverWatchSessionsAutomatically/);
assert.match(recorder,/history = stored\.history/);
assert.match(recorder,/recordingDeparture\.observe\(fix, resort: resort\)/);
assert.doesNotMatch(read('ios/SlopeBuddy/SlopeBuddyApp.swift'),/receiveWatchRecordings/);
assert.doesNotMatch(read('ios/SlopeBuddy/PrototypeView.swift'),/recoverWatchSessionsAutomatically/);
assert.doesNotMatch(app,/Apple Watch|Watch only|Connect watch|Disconnect watch|Watch disconnected|Watch sync/);
assert.match(workflow,/prepare-phone-signing\.mjs/);
assert.match(workflow,/test ! -e "\$app\/Watch"/);
assert.doesNotMatch(workflow,/scheme SlopeBuddyWatch|watchOS Simulator|prepare-watch-signing/);
assert.match(read('ios/distribute-beta.mjs'),/const internalOnly = process\.argv\.includes\("--internal-only"\)/);

const context=vm.createContext({navigator:{userAgent:'iPhone',maxTouchPoints:1},sessionKey:day=>day.endedAt});
vm.runInContext(app.slice(app.indexOf('function recordingDeviceLabel'),app.indexOf('function speedGauge'))+
  app.slice(app.indexOf('const fresh='),app.indexOf('function App(){'))+
  '\nthis.initial=init;this.reduce=reducer;this.label=recordingDeviceLabel;',context);
assert.equal(context.label({isTablet:false}),'Phone Recording');
assert.equal(context.label({isTablet:true}),'Tablet Recording');
const old={...context.initial,connected:false,owner:'Watch',device:'Watch only',history:[{id:'prior',runs:[]} ]};
let state=context.reduce(old,{type:'start'});
assert(state.active,'Old disconnected-watch settings cannot block the phone recording');
state=context.reduce(state,{type:'tick'});
assert(state.d.sec>0);
state=context.reduce(state,{type:'end'});
assert(!state.active);
assert.equal(state.history.length,2);
assert.equal(state.history[1].id,'prior','Keep existing saved history');
console.log('Verified phone/iPad-only targets, signing, history preservation, controls, location grace and internal tester routing.');

// Release checkpoint: app-wide regression reviewed for the phone-only internal beta.
