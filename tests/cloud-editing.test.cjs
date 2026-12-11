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
 const storage=new Map(),server=new Map(),calls=[],pending=[],applies=[],timers=[];
 let current={id:'a'},authCallback,state,editing=false,hold=()=>false;
 const session=()=>({user:current,access_token:'token-'+current.id});
 function request(run){const headers=new Map(),builder={setHeader(key,value){headers.set(key.toLowerCase(),value);return builder;},then(resolve,reject){return Promise.resolve().then(()=>run(headers)).then(resolve,reject);}};return builder;}
 function send(name,args,headers){
  const owner=(headers.get('authorization')||'Bearer token-'+current.id).replace('Bearer token-','');
  const call={name,args:copy(args),owner};calls.push(call);let result;
  if(name==='select')result={data:copy([...server.values()].filter(item=>item.user_id===owner&&owner===args.user))};
  else if(name==='trainer_progress')result={data:{}};
  else if(name==='trainer_account_info')result={data:{isAdmin:false}};
  else if(name==='trainer_put_item'){
   const key=owner+'/'+args.p_key,old=server.get(key);
   if((old?.revision||0)!==args.p_expected)result={data:{status:'conflict',item:copy(old||null)}};
   else{const item={user_id:owner,item_key:args.p_key,revision:(old?.revision||0)+1,body:copy(args.p_body)};server.set(key,item);result={data:{status:'saved',item:copy(item)}};}
  }else result={data:null};
  if(hold(call))return new Promise(resolve=>pending.push({...call,release:()=>resolve(result)}));
  return result;
 }
 const client={
  auth:{initialize:async()=>({error:null}),onAuthStateChange:fn=>{authCallback=fn;},getSession:async()=>({data:{session:session()}})},
  rpc:(name,args)=>request(headers=>send(name,args,headers)),
  from:()=>{let user;const chain={select:()=>chain,eq:(key,value)=>{user=value;return chain;},order:()=>chain,range:()=>request(headers=>send('select',{user},headers))};return chain;}
 };
 const context={console,crypto,Map,Set,Date,JSON,Promise,document:{querySelector:()=>null},navigator:{onLine:true},
  localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},
  setTimeout:(fn,delay)=>{const timer={fn,delay,cancelled:false};timers.push(timer);return timer;},clearTimeout:timer=>{if(timer)timer.cancelled=true;},
  supabase:{createClient:()=>client},CloudCore:C,TRAINER_CLOUD_CONFIG:{enabled:true,url:'https://example.invalid',publishableKey:'public-test-key'}};
 context.window=context;context.addEventListener=()=>{};
 vm.createContext(context);vm.runInContext(source,context);
 const api=context.TrainerCloud;
 return {api,storage,server,calls,pending,applies,
  get state(){return state;},get queries(){return calls.filter(call=>call.name==='select').length;},
  setEditing:value=>{editing=value;},setHold:fn=>{hold=fn;},
  seed:(owner,key,body,revision=1)=>server.set(owner+'/'+key,{user_id:owner,item_key:key,revision,body:copy(body)}),
  box:owner=>JSON.parse(storage.get('trainer.cloud.v1.'+owner)),
  init:async()=>{await api.init([{id:'q'},{id:'r'}]);state=api.readState();api.attach({read:()=>state,isEditing:()=>editing,apply:(next,accountChanged=false)=>{applies.push({state:copy(next),accountChanged});state=next;}});},
  changeAccount:owner=>{current={id:owner};authCallback('SIGNED_IN',session());for(const timer of timers.splice(0))if(timer.delay===0&&!timer.cancelled)timer.fn();}
 };
}

(async()=>{
 // An acknowledged note save must not recreate a focused editor, or recreate it on blur.
 {
  const h=harness();await h.init();const live=h.state,queries=h.queries;
  h.setEditing(true);h.state.notes.q='한글 메모';h.api.saveState(h.state);await h.api.sync();
  assert.equal(h.server.get('a/note:q').body.text,'한글 메모');assert.equal(h.queries,queries);assert.equal(h.applies.length,0);
  h.setEditing(false);await h.api.sync();assert.equal(h.applies.length,0);assert.equal(h.state,live);
 }
 // Equivalent state, including maps with a different key order, updates revisions without a render.
 {
  const h=harness();h.seed('a','note:r',{text:'두 번째'});h.seed('a','note:q',{text:'첫 번째'});await h.init();
  h.state.notes={q:'첫 번째',r:'두 번째'};h.seed('a','note:q',{text:'첫 번째'},2);
  await h.api.sync();assert.equal(h.applies.length,0);assert.equal(h.box('a').items['note:q'].revision,2);
  h.state.notes.q='수정';h.api.saveState(h.state);await h.api.sync();
  assert.equal(h.calls.find(call=>call.name==='trainer_put_item').args.p_expected,2);assert.equal(h.applies.length,0);
 }
 // A real server change is applied after editing ends, once, then repeated pulls are no-ops.
 {
  const h=harness();await h.init();h.seed('a','note:q',{text:'다른 기기의 메모'});const queries=h.queries;
  h.setEditing(true);await h.api.sync();assert.equal(h.queries,queries);assert.equal(h.state.notes.q,undefined);
  h.setEditing(false);await h.api.sync();assert.equal(h.state.notes.q,'다른 기기의 메모');assert.equal(h.applies.length,1);
  await h.api.sync();assert.equal(h.applies.length,1);
 }
 // IME can start after a pull begins, before the app has any updated draft in state.
 {
  const h=harness();await h.init();h.seed('a','note:q',{text:'원격 내용'});h.setHold(call=>call.name==='select');
  const sync=h.api.sync();await tick();h.setEditing(true);h.pending[0].release();await sync;
  assert.equal(h.applies.length,0);assert.equal(h.state.notes.q,undefined);
  h.setEditing(false);h.setHold(()=>false);await h.api.sync();assert.equal(h.state.notes.q,'원격 내용');assert.equal(h.applies.length,1);
 }
 // A late pull may finish after blur but before the debounced save; the newer draft still wins.
 {
  const h=harness();h.seed('a','note:q',{text:'이전 메모'});await h.init();h.setHold(call=>call.name==='trainer_progress');
  const sync=h.api.sync();await tick();h.state.notes.q='방금 입력한 메모';h.setEditing(false);h.pending[0].release();await sync;
  assert.equal(h.state.notes.q,'방금 입력한 메모');assert.equal(h.applies.length,0);
  h.setHold(()=>false);const queries=h.queries;await h.api.sync();assert.equal(h.queries,queries,'unsaved draft prevents a fresh pull too');
  assert.equal(h.state.notes.q,'방금 입력한 메모');h.api.saveState(h.state);await h.api.sync();
  assert.equal(h.server.get('a/note:q').body.text,'방금 입력한 메모');assert.equal(h.applies.length,0);
 }
 // Preserve the local timer cursor for the same session, both on no-op pulls and real updates.
 {
  const h=harness();h.seed('a','session:s',{id:'s',ids:['q'],exam:'health',mode:'subject',startedAt:1,answers:{},elapsedMs:500,completed:false});await h.init();
  const session=h.state.session;session.lastTick=12345;await h.api.sync();
  assert.equal(h.applies.length,0);assert.equal(h.state.session,session);assert.equal(h.box('a').state.session.lastTick,12345);
  h.seed('a','note:r',{text:'새 서버 메모'});await h.api.sync();
  assert.equal(h.applies.length,1);assert.equal(h.state.session.lastTick,12345);assert.equal(h.state.session.elapsedMs,500);
 }
 // Changing accounts clears the old editor immediately, even when the editing hook is still true.
 {
  const h=harness();h.seed('a','note:q',{text:'A의 메모'});await h.init();h.setEditing(true);
  h.changeAccount('b');await tick();assert.equal(h.api.accountId(),'b');assert.equal(h.applies.length,1);
  assert.equal(h.applies[0].accountChanged,true);assert.deepEqual(copy(h.state.notes),{});
 }
 console.log('PASS: editing-safe uploads, no-op pull rendering, draft protection before debounce and after blur, late IME protection, session timer preservation, immediate account isolation');
})().catch(error=>{console.error(error);process.exitCode=1;});
