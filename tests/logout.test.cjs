// Real cloud controller, simulated DOM/Auth/Data API. No network, accounts, or emails.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const C=require('../js/cloud-core.js'),copy=value=>JSON.parse(JSON.stringify(value)),tick=()=>new Promise(setImmediate);
const root=path.join(__dirname,'..'),source=fs.readFileSync(path.join(root,'js/cloud.js'),'utf8');
function deferred(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}
function harness({owner='a',admin=false}={}){
 const storage=new Map(),timers=new Map(),server=new Map(),calls=[],signOutCalls=[],pending=[],applied=[],redirects=[];
 let current=owner?{id:owner,email:admin?'withkyobody@gmail.com':owner+'@example.invalid'}:null,authCallback,state,sequence=0,dialog,hold=()=>false,signOutResult=async()=>({error:null});
 const guest=C.fresh();guest.notes.q='로그인 전 기록';storage.set('motionnote.study.v1',JSON.stringify(guest));
 const guestRaw=storage.get('motionnote.study.v1');
 function element(id,dataset={}){return {id,dataset,type:'button',hidden:id==='cloud-logout',disabled:false,textContent:'',open:false,listeners:new Map(),
  addEventListener(name,fn){this.listeners.set(name,[...(this.listeners.get(name)||[]),fn]);},closest(selector){return selector==='button'?this:null;},
  showModal(){this.open=true;},close(){this.open=false;},querySelector(){return null;},setAttribute(){}};}
 const logoutButton=element('cloud-logout',{cloud:'logout'}),accountButton=element('cloud-account'),status=element('cloud-status'),label=element('cloud-storage-label');
 const modalLogout=element('dialog-logout',{cloud:'logout'});
 const document={querySelector(selector){return {'#cloud-logout':logoutButton,'#cloud-account':accountButton,'#cloud-status':status,'#cloud-storage-label':label,'#account-dialog':dialog,'#stats-table':admin?{id:'stats-table'}:null}[selector]||null;},querySelectorAll(selector){return selector.includes('logout')?[logoutButton,...(dialog?.open?[modalLogout]:[])]:[];},createElement(tag){assert.equal(tag,'dialog');dialog=element('account-dialog');return dialog;},body:{append(){}}};
 const session=()=>current?{user:current,access_token:'test-token-'+current.id}:null;
 function request(run){const headers=new Map(),builder={setHeader(key,value){headers.set(key.toLowerCase(),value);return builder;},then(ok,fail){return Promise.resolve().then(()=>run(headers)).then(ok,fail);}};return builder;}
 const requestOwner=headers=>(headers.get('authorization')||'Bearer test-token-'+current?.id).replace('Bearer test-token-','');
 function result(call){
  if(call.name==='select')return {data:copy([...server.values()].filter(item=>item.user_id===call.owner&&item.user_id===call.args.user))};
  if(call.name==='trainer_progress')return {data:{}};
  if(call.name==='trainer_account_info')return {data:{isAdmin:admin,userId:call.owner,email:admin?'withkyobody@gmail.com':call.owner+'@example.invalid'}};
  if(call.name==='trainer_put_item'){
   const key=call.owner+'/'+call.args.p_key,old=server.get(key);
   const item={user_id:call.owner,item_key:call.args.p_key,revision:(old?.revision||0)+1,body:copy(call.args.p_body)};server.set(key,item);return {data:{status:'saved',item:copy(item)}};
  }
  return {data:null};
 }
 function send(name,args,headers){const call={name,args:copy(args),owner:requestOwner(headers)};calls.push(call);if(hold(call))return new Promise(resolve=>pending.push({...call,succeed:()=>resolve(result(call))}));return result(call);}
 const client={auth:{initialize:async()=>({error:null}),onAuthStateChange(fn){authCallback=fn;},getSession:async()=>({data:{session:session()},error:null}),
  async signOut(options){const before=current?.id;signOutCalls.push(copy(options));const outcome=await signOutResult();if(!outcome?.error&&current?.id===before){current=null;authCallback('SIGNED_OUT',null);}return outcome;}},
  rpc:(name,args)=>request(headers=>send(name,args,headers)),from(){let user;const chain={select:()=>chain,eq:(key,value)=>{user=value;return chain;},order:()=>chain,range:()=>request(headers=>send('select',{user},headers))};return chain;}};
 const context={console,crypto,structuredClone,document,location:{replace:url=>redirects.push(url)},navigator:{onLine:true},localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},
  setTimeout(fn,delay){const id=++sequence;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id),supabase:{createClient:()=>client},CloudCore:C,
  TRAINER_CLOUD_CONFIG:{enabled:true,url:'https://example.invalid',publishableKey:'public-test-key',publicSignupReady:true,adminEmail:'admin@example.invalid'}};
 context.window=context;context.addEventListener=()=>{};vm.createContext(context);vm.runInContext(source,context);
 const api=context.TrainerCloud;
 function deliverAuth(){for(const [id,timer] of [...timers])if(timer.delay===0){timers.delete(id);timer.fn();}}
 return {api,context,storage,server,guestRaw,calls,signOutCalls,pending,applied,redirects,logoutButton,accountButton,client,
  async init(){await api.init([{id:'q'},{id:'r'}]);state=api.readState()||C.fresh();api.attach({read:()=>state,apply:next=>{state=next;applied.push(copy(next));},isEditing:()=>false});},
  get state(){return state;},get dialog(){return dialog;},box:id=>JSON.parse(storage.get('trainer.cloud.v1.'+id)),
  setHold(fn){hold=fn;},setSignOut(fn){signOutResult=fn;},
  changeAccount(id,deliver=true,event=id?'SIGNED_IN':'SIGNED_OUT'){current=id?{id,email:id+'@example.invalid'}:null;authCallback(event,session());if(deliver)deliverAuth();},deliverAuth,
  headerClick(){assert(logoutButton.listeners.has('click'),'visible button must have native click wiring');return Promise.all(logoutButton.listeners.get('click').map(fn=>fn({target:logoutButton,preventDefault(){}})));},
  dialogClick(){return Promise.all(dialog.listeners.get('click').map(fn=>fn({target:modalLogout,preventDefault(){}})));}
 };
}
(async()=>{
 // Both entry pages must contain a real guest-hidden logout control, not only modal markup.
 for(const filename of ['index.html','admin.html']){
  const html=fs.readFileSync(path.join(root,filename),'utf8'),button=html.match(/<button\b[^>]*\bid="cloud-logout"[^>]*>[\s\S]*?<\/button>/);
  assert(button,filename+' needs a visible-page logout button');assert.match(button[0],/\bhidden\b/);assert.match(button[0],/로그아웃/);
 }
 assert.match(fs.readFileSync(path.join(root,'css/cloud.css'),'utf8'),/#cloud-logout\[hidden\]\s*\{\s*display\s*:\s*none\s*;?\s*\}/);
 {
  const h=harness({owner:null});await h.init();assert.equal(h.logoutButton.hidden,true);assert.equal(h.api.loggedIn(),false);
  h.changeAccount('a');await tick();assert.equal(h.logoutButton.hidden,false);assert.equal(h.logoutButton.textContent,'로그아웃');assert.equal(h.logoutButton.disabled,false);
 }
 // Save the current editor draft and existing pending work, including offline logout.
 // Header and dialog controls share the same duplicate-guarded logout operation.
 {
  const h=harness();await h.init();h.context.navigator.onLine=false;h.state.notes.r='기존 전송 대기';h.api.saveState(h.state);h.state.notes.q='아직 자동 저장 전인 메모';h.api.showAccount();
  const gate=deferred();h.setSignOut(()=>gate.promise);const first=h.headerClick();await tick();
  assert.equal(h.signOutCalls.length,1);assert.deepEqual(h.signOutCalls[0],{scope:'local'});assert.equal(h.logoutButton.disabled,true);assert.equal(h.logoutButton.textContent,'로그아웃 중…');assert.equal(h.accountButton.disabled,true);
  const duplicate=h.dialogClick();await tick();assert.equal(h.signOutCalls.length,1);
  assert.equal(h.box('a').state.notes.q,'아직 자동 저장 전인 메모');assert.equal(h.box('a').queue.length,2);assert.equal(h.storage.get('motionnote.study.v1'),h.guestRaw);
  gate.resolve({error:null});await first;await duplicate;h.deliverAuth();await tick();
  assert.equal(h.api.loggedIn(),false);assert.equal(h.logoutButton.hidden,true);assert.equal(h.dialog.open,false);assert.equal(h.state.notes.q,'로그인 전 기록');assert.equal(h.accountButton.disabled,false);assert.equal(h.box('a').queue.length,2);
  h.changeAccount('a');await tick();assert.equal(h.state.notes.q,'아직 자동 저장 전인 메모');assert.equal(h.state.notes.r,'기존 전송 대기');assert.equal(h.box('a').queue.length,2);
 }
 // A returned SDK error must keep the member visible, show feedback, and permit retry.
 {
  const h=harness();await h.init();h.setSignOut(async()=>({error:{message:'로그아웃 요청에 실패했습니다.'}}));await h.headerClick();
  assert.equal(h.api.accountId(),'a');assert.equal(h.logoutButton.hidden,false);assert.equal(h.logoutButton.disabled,false);assert.equal(h.accountButton.disabled,false);assert.match(h.dialog.innerHTML,/로그아웃 요청에 실패/);
  h.setSignOut(async()=>({error:null}));await h.headerClick();assert.equal(h.signOutCalls.length,2);assert.equal(h.api.loggedIn(),false);
 }
 // A previous member's network response cannot restore their screen after successful logout.
 {
  const h=harness();await h.init();h.server.set('a/note:q',{user_id:'a',item_key:'note:q',revision:1,body:{text:'이전 회원의 서버 메모'}});h.setHold(call=>call.name==='select');const sync=h.api.sync();await tick();assert.equal(h.pending.length,1);
  await h.api.logout();const guest=copy(h.state),applied=h.applied.length;h.pending[0].succeed();assert.equal(await sync,false);
  assert.deepEqual(copy(h.state),guest);assert.equal(h.applied.length,applied);assert.equal(h.api.loggedIn(),false);assert.equal(h.logoutButton.hidden,true);
 }
 // The SDK may switch accounts before its scheduled application callback; do not sign out B.
 {
  const h=harness();await h.init();h.state.notes.q='A의 마지막 메모';h.changeAccount('b',false);
  assert.equal(await h.api.logout(),false);assert.equal(h.signOutCalls.length,0);assert.equal(h.box('a').state.notes.q,'A의 마지막 메모');
  h.deliverAuth();await tick();assert.equal(h.api.accountId(),'b');assert.equal(h.logoutButton.hidden,false);assert.equal(h.logoutButton.disabled,false);
 }
 // Session-check failures must be surfaced without making a signOut request.
 {
  const h=harness();await h.init();h.client.auth.getSession=async()=>({data:{session:null},error:{message:'세션 확인에 실패했습니다.'}});await h.headerClick();
  assert.equal(h.signOutCalls.length,0);assert.equal(h.api.accountId(),'a');assert.equal(h.logoutButton.disabled,false);assert.match(h.dialog.innerHTML,/세션 확인에 실패/);
 }
 // Logging out of a recovery session must return to normal guest login controls.
 {
  const h=harness();await h.init();h.changeAccount('a',true,'PASSWORD_RECOVERY');await tick();h.api.showAccount();assert.doesNotMatch(h.dialog.innerHTML,/data-auth-tab="login"/);
  await h.api.logout();h.api.showAccount();assert.match(h.dialog.innerHTML,/data-auth-tab="login"/);assert.match(h.dialog.innerHTML,/name="email"/);assert.equal(h.api.loggedIn(),false);
 }
 // A successful administrator logout leaves the statistics page; a failed one stays usable.
 {
  const h=harness({admin:true});await h.init();assert.equal(h.api.isAdmin(),true);
  h.setSignOut(async()=>({error:{message:'관리자 로그아웃에 실패했습니다.'}}));await h.headerClick();
  assert.deepEqual(h.redirects,[]);assert.equal(h.api.loggedIn(),true);assert.equal(h.api.isAdmin(),true);assert.equal(h.logoutButton.disabled,false);
  h.setSignOut(async()=>({error:null}));await h.headerClick();
  assert.deepEqual(h.redirects,['./']);assert.equal(h.api.loggedIn(),false);assert.equal(h.api.isAdmin(),false);
 }
 console.log('PASS: logout visibility/native wiring, local-scope duplicate guard, offline draft/queue retention, error retry, late-response isolation, SDK account race, recovery exit, admin redirect');
})().catch(error=>{console.error(error);process.exitCode=1;});
