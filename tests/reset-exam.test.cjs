// Run the actual UI action with deferred confirmation/server responses. No network or account writes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../js/app.js'),'utf8');
const start=source.indexOf('async function resetExam(){'),end=source.indexOf('\nasync function action(',start);
assert(start>=0&&end>start,'resetExam must be extracted from the application');
const resetSource=source.slice(start,end);
const clone=value=>JSON.parse(JSON.stringify(value));
function deferred(){let resolve,reject;const promise=new Promise((ok,fail)=>{resolve=ok;reject=fail;});return {promise,resolve,reject};}
function initialState(owner='A'){
 return {exam:'health',records:{h:{exam:'health',owner},s:{exam:'sports',owner}},notes:{h:owner+' health',s:owner+' sports'},bookmarks:['h','s'],history:[{id:owner+'-h',exam:'health'},{id:owner+'-s',exam:'sports'}],session:{id:owner+'-session',exam:'health'},settings:{health:{minutes:100},sports:{minutes:100}}};
}
function harness({owner='A',cloud=true,accountGetter=true}={}){
 const confirmation=deferred(),response=deferred(),calls=[],messages=[];let account=owner,saves=0,renders=0;
 const context={state:initialState(owner),BANK:[{id:'h',exam:'health'},{id:'s',exam:'sports'}],CONFIG:{health:{name:'건강운동관리사'},sports:{name:'생활스포츠지도사'}},modal:(...args)=>{calls.push({kind:'confirm',args});return confirmation.promise;},toast:message=>messages.push(message),save:()=>{saves++;return true;},render:()=>{renders++;}};
 context.window=context;
 if(cloud){context.TrainerCloud={reset:exam=>{calls.push({kind:'reset',exam,owner:account});return response.promise;}};if(accountGetter)context.TrainerCloud.accountId=()=>account;}
 vm.createContext(context);vm.runInContext(resetSource,context);
 return {context,confirmation,response,calls,messages,run:()=>context.resetExam(),switchAccount(next){account=next;context.state=initialState(next);},get saves(){return saves;},get renders(){return renders;}};
}
const afterMicrotasks=()=>new Promise(resolve=>setImmediate(resolve));
function expectOnlyHealthReset(h){
 const s=h.context.state;
 assert.equal(s.records.h,undefined);assert.equal(s.notes.h,undefined);
 assert.equal(s.records.s.exam,'sports');assert.equal(s.notes.s.endsWith('sports'),true);
 assert.deepEqual(clone(s.bookmarks),['s']);assert.deepEqual(clone(s.history).map(x=>x.exam),['sports']);
 assert.deepEqual(clone(s.settings),{health:{minutes:100},sports:{minutes:100}});
 assert.equal(h.saves,1);assert.equal(h.renders,1);
 assert.match(h.messages.at(-1),/건강운동관리사 기록을 초기화/);
}
(async()=>{
 // Cancellation must neither send a reset nor change either exam locally.
 {
  const h=harness(),before=clone(h.context.state),run=h.run();h.confirmation.resolve(false);await run;
  assert.deepEqual(clone(h.context.state),before);assert.equal(h.calls.filter(x=>x.kind==='reset').length,0);assert.equal(h.saves,0);assert.equal(h.renders,0);
 }
 // The confirmation names the captured exam even if the selected tab changes before approval.
 {
  const h=harness(),run=h.run();assert.match(h.calls[0].args[1],/건강운동관리사/);
  h.context.state.exam='sports';h.confirmation.resolve(true);await afterMicrotasks();
  assert.deepEqual(h.calls.find(x=>x.kind==='reset'),{kind:'reset',exam:'health',owner:'A'});
  h.response.resolve(true);await run;expectOnlyHealthReset(h);assert.equal(h.context.state.exam,'sports');assert.equal(h.context.state.session,null);
 }
 // A tab change during the server request must not delete that tab's records or active session.
 {
  const h=harness(),run=h.run();h.confirmation.resolve(true);await afterMicrotasks();
  h.context.state.exam='sports';h.context.state.session={id:'sports-session',exam:'sports'};
  h.response.resolve(true);await run;expectOnlyHealthReset(h);assert.equal(h.context.state.exam,'sports');assert.equal(h.context.state.session.id,'sports-session');
 }
 // Switching accounts while the confirmation is open must prevent the server call.
 for(const [from,to] of [['A','B'],[null,'B'],['A',null]]){
  const h=harness({owner:from}),run=h.run();h.switchAccount(to);const next=clone(h.context.state);
  h.confirmation.resolve(true);await run;
  assert.deepEqual(clone(h.context.state),next);assert.equal(h.calls.filter(x=>x.kind==='reset').length,0);assert.equal(h.saves,0);assert.equal(h.renders,0);assert.match(h.messages.at(-1),/계정이 변경/);
 }
 // An old server response cannot clear the new account, regardless of success or failure.
 for(const outcome of ['success','failure']){
  const h=harness(),run=h.run();h.confirmation.resolve(true);await afterMicrotasks();h.switchAccount('B');const next=clone(h.context.state);
  if(outcome==='success')h.response.resolve(true);else h.response.reject(Error('old request failed'));
  await run;assert.deepEqual(clone(h.context.state),next);assert.equal(h.saves,0);assert.equal(h.renders,0);assert.match(h.messages.at(-1),/계정이 변경/);
 }
 // A failed server reset must keep the same account's complete local records.
 {
  const h=harness(),before=clone(h.context.state),run=h.run();h.confirmation.resolve(true);await afterMicrotasks();h.response.reject(Error('동기화를 마친 뒤 초기화해 주세요.'));await run;
  assert.deepEqual(clone(h.context.state),before);assert.equal(h.saves,0);assert.equal(h.renders,0);assert.match(h.messages.at(-1),/동기화를 마친 뒤/);
 }
 // Guest-only builds and an older guest API without accountId retain local reset behavior.
 for(const cloud of [false,true]){
  const h=harness({owner:null,cloud,accountGetter:false}),run=h.run();h.confirmation.resolve(true);if(cloud)h.response.resolve(true);await run;
  expectOnlyHealthReset(h);assert.equal(h.context.state.session,null);
 }
 console.log('PASS: reset confirmation/cancel, captured exam during tab changes, account switches before/after server calls, failed reset preservation, guest compatibility');
})().catch(error=>{console.error(error);process.exitCode=1;});
