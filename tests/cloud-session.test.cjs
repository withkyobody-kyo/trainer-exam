const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const crypto=require('node:crypto');
const C=require('../js/cloud-core.js');
const source=fs.readFileSync(path.join(__dirname,'../js/cloud.js'),'utf8');
const copy=value=>JSON.parse(JSON.stringify(value));
const tick=()=>new Promise(setImmediate);

function harness(){
 const storage=new Map(),server=new Map(),operations=new Map(),events={},timers=[],calls=[],pending=[];
 let current={id:'a',email:'a@example.invalid'},authCallback,state,locked=0,hold=()=>false;
 const session=()=>current?{user:current,access_token:'token-'+current.id}:null;
 function makeRequest(run){
  const headers=new Map();
  const builder={setHeader(key,value){headers.set(key.toLowerCase(),value);return builder;},then(resolve,reject){return Promise.resolve().then(()=>run(headers)).then(resolve,reject);}};
  return builder;
 }
 const ownerFrom=headers=>(headers.get('authorization')||'Bearer token-'+current?.id).replace('Bearer token-','');
 function result(call){
  const {owner,name,args}=call;
  if(name==='select')return {data:copy([...server.values()].filter(item=>item.user_id===owner&&item.user_id===args.user))};
  if(name==='trainer_account_info')return {data:{isAdmin:false}};
  if(name==='trainer_progress')return {data:{}};
  if(name==='trainer_put_item'){
   const key=owner+'/'+args.p_key,old=server.get(key),op=owner+'/'+args.p_operation;
   if(operations.has(op))return {data:{status:'saved',item:copy(old),retry:true}};
   if((old?.revision||0)!==args.p_expected)return {data:{status:'conflict',item:copy(old||null)}};
   const item={user_id:owner,item_key:args.p_key,revision:(old?.revision||0)+1,body:copy(args.p_body)};
   server.set(key,item);operations.set(op,true);return {data:{status:'saved',item:copy(item)}};
  }
  return {data:null};
 }
 function send(name,args,headers){
  const call={name,args:copy(args),owner:ownerFrom(headers)};calls.push(call);
  if(hold(call))return new Promise(resolve=>pending.push({...call,succeed:()=>resolve(result(call)),fail:()=>resolve({error:{message:'Failed to fetch'}})}));
  return result(call);
 }
 const client={
  auth:{initialize:async()=>({error:null}),onAuthStateChange:fn=>{authCallback=fn;},getSession:async()=>({data:{session:session()}})},
  rpc:(name,args)=>makeRequest(headers=>send(name,args,headers)),
  from:()=>{let user;const chain={select:()=>chain,eq:(key,value)=>{user=value;return chain;},order:()=>chain,range:()=>makeRequest(headers=>send('select',{user},headers))};return chain;}
 };
 const context={console,crypto,Map,Set,Date,JSON,Promise,document:{querySelector:()=>null},navigator:{onLine:true},
  localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},
  setTimeout:(fn,delay)=>{const timer={fn,delay,cancelled:false};timers.push(timer);return timer;},clearTimeout:timer=>{if(timer)timer.cancelled=true;},
  supabase:{createClient:()=>client},CloudCore:C,TRAINER_CLOUD_CONFIG:{enabled:true,url:'https://example.invalid',publishableKey:'public-test-key'}};
 context.window=context;context.addEventListener=(name,fn)=>{events[name]=fn;};
 vm.createContext(context);vm.runInContext(source,context);
 const api=context.TrainerCloud;
 function deliverAuth(){for(const timer of timers.splice(0))if(timer.delay===0&&!timer.cancelled)timer.fn();}
 return {api,storage,server,calls,pending,context,events,
  init:async()=>{await api.init([{id:'q'},{id:'r'}]);state=api.readState();api.attach({read:()=>state,apply:next=>{state=next;},lock:()=>{locked++;}});},
  get state(){return state;},get locked(){return locked;},
  setHold:fn=>{hold=fn;},
  changeAccount:(id,deliver=true)=>{current=id?{id,email:id+'@example.invalid'}:null;authCallback(id?'SIGNED_IN':'SIGNED_OUT',session());if(deliver)deliverAuth();},deliverAuth,
  box:id=>JSON.parse(storage.get('trainer.cloud.v1.'+id)),
  cache:(id,notes)=>{const next=C.fresh();next.notes=copy(notes);storage.set('trainer.cloud.v1.'+id,JSON.stringify({state:next,items:{},queue:Object.entries(notes).map(([q,text])=>({kind:'item',operation:crypto.randomUUID(),key:'note:'+q,body:{text},expected:0,sent:false})),conflicts:{},receipts:{},seen:[],imported:false}));}
 };
}

(async()=>{
 // A completed request from the old account must not release the new account's sync lock.
 {
  const h=harness();await h.init();h.setHold(call=>call.name==='trainer_put_item');
  h.state.notes.q='A';h.api.saveState(h.state);const oldSync=h.api.sync();await tick();
  h.cache('b',{q:'B first',r:'B pending'});h.changeAccount('b');await tick();
  h.pending[0].succeed();assert.equal(await oldSync,false);await tick();
  const extraSync=h.api.sync();await tick();
  assert.equal(h.pending.length,2,'a second drain must not resend B first operation');
  h.pending[1].succeed();await tick();assert.equal(h.pending[2].args.p_key,'note:r');
  h.pending[2].fail();assert.equal(await extraSync,false);await tick();
  assert.equal(h.box('b').queue.length,1);assert.equal(h.box('b').state.notes.r,'B pending');
  const retry=h.api.sync();await tick();h.pending[3].succeed();assert.equal(await retry,true);
  assert.equal(h.server.get('b/note:r').body.text,'B pending');assert.equal(h.box('b').queue.length,0);
 }
 // The SDK can change tokens before its scheduled UI callback; writes keep their original owner.
 {
  const h=harness();await h.init();h.state.notes.q='belongs to A';h.api.saveState(h.state);
  h.changeAccount('b',false);await h.api.sync();
  assert.equal(h.server.get('a/note:q').body.text,'belongs to A');assert.equal(h.server.has('b/note:q'),false);
  h.deliverAuth();await tick();assert.equal(h.api.accountId(),'b');assert.deepEqual(copy(h.state.notes),{});
 }
 // A stale tab must not erase another tab's newer pending cache on pagehide or after its RPC returns.
 {
  const h=harness();await h.init();h.setHold(call=>call.name==='trainer_put_item');
  h.state.notes.q='this tab';h.api.saveState(h.state);const inFlight=h.api.sync();await tick();
  h.cache('a',{r:'newer tab'});const newer=h.storage.get('trainer.cloud.v1.a');
  h.events.storage({key:'trainer.cloud.v1.a'});assert.equal(h.locked,1);
  h.api.saveState(h.state);h.pending[0].succeed();assert.equal(await inFlight,false);assert.equal(await h.api.sync(),false);
  assert.equal(h.storage.get('trainer.cloud.v1.a'),newer);
  const backups=[...h.storage].filter(([key])=>key.startsWith('trainer.cloud.v1.a.recovery.'));
  assert.equal(backups.length,1);const backup=JSON.parse(backups[0][1]);
  assert.equal(backup.kind,'motionnote-backup');assert.equal(backup.state.notes.q,'this tab');assert.equal(backup.cloud.queue.length,1);
 }
 // Reset completion for A must not empty B's offline queue or clear B's current screen.
 {
  const h=harness();await h.init();h.setHold(call=>call.name==='trainer_reset_exam');
  const reset=h.api.reset('health');const rejected=assert.rejects(reset,/로그인 계정/);await tick();
  h.cache('b',{q:'B unsent'});h.context.navigator.onLine=false;h.changeAccount('b');await tick();
  h.pending[0].succeed();await rejected;
  assert.equal(h.box('b').queue.length,1);assert.equal(h.state.notes.q,'B unsent');assert.equal(h.pending[0].owner,'a');
 }
 // Import interrupted during its initial pull must not import the prior account's records into B.
 {
  const h=harness();await h.init();h.setHold(call=>call.name==='select'&&call.owner==='a');
  const legacy=C.fresh();legacy.notes.q='A private note';
  const imported=h.api.importState(legacy);const rejected=assert.rejects(imported,/대기 중인 저장|로그인 계정/);await tick();
  h.context.navigator.onLine=false;h.changeAccount('b');await tick();h.pending[0].succeed();await rejected;
  assert.equal(h.calls.some(call=>call.name==='trainer_import_records'),false);assert.deepEqual(copy(h.state.notes),{});
 }
 // New pending work created while a reset is in flight remains available for retry.
 {
  const h=harness();await h.init();h.setHold(call=>call.name==='trainer_reset_exam');
  const reset=h.api.reset('health');await tick();h.state.notes.r='new pending note';h.api.saveState(h.state);
  h.pending[0].succeed();assert.equal(await reset,true);assert.equal(h.box('a').queue.length,1);
  await h.api.sync();assert.equal(h.server.get('a/note:r').body.text,'new pending note');
 }
 console.log('PASS: account-switch queue retention, request token ownership, stale-tab write blocking and recovery backup, reset/import cancellation, concurrent pending-work preservation');
})().catch(error=>{console.error(error);process.exitCode=1;});
