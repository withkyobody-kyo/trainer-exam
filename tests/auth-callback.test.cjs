// Run the actual cloud controller with a small DOM and Auth mock. No network or email.
// Callback values below are deliberately invalid fixtures, never real credentials.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const C=require('../js/cloud-core.js'),copy=value=>JSON.parse(JSON.stringify(value));
const source=fs.readFileSync(path.join(__dirname,'../js/cloud.js'),'utf8');
const base='https://example.invalid/trainer-exam/',marker='PRIVATE_CALLBACK_FIXTURE';
const member={user:{id:'member-a',email:'member@example.invalid'},access_token:'invalid-session-fixture'};
const callback=type=>base+'?campaign=keep#'+new URLSearchParams({access_token:marker,refresh_token:'invalid-refresh-fixture',expires_in:'3600',token_type:'bearer',type});
const expired={name:'AuthImplicitGrantRedirectError',message:'Email link is invalid or has expired',details:{code:'otp_expired'}};
const errorLink=(description='fixture error')=>base+'?campaign=keep#'+new URLSearchParams({section:'keep',error:'access_denied',error_code:'otp_expired',error_description:description});
const decode=value=>value.replace(/&(amp|quot|#39|lt|gt);/g,(_,key)=>({amp:'&',quot:'"','#39':"'",lt:'<',gt:'>'}[key]));
function attributes(html){const out={};for(const m of html.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g))out[m[1]]=decode(m[2]??m[3]??m[4]??'');return out;}
function deferred(){let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};}

function harness({url=base,session=null,initError=null,sessionError=null,clearOnCreate=false,authEvent=null}={}){
 const storage=new Map(),timers=new Map(),calls=[],logs=[];let dialog,sequence=0,authCallback,current=session,initializations=0,sessionReads=0;
 const guest=C.fresh();guest.notes.q='게스트 기록';storage.set('motionnote.study.v1',JSON.stringify(guest));const guestRaw=storage.get('motionnote.study.v1');
 const location=new URL(url),history={state:{fixture:true},replaceState(state,unused,next){this.state=state;location.href=new URL(next,location.href).href;}};
 function element(tag='button',id=''){
  return {tagName:tag.toUpperCase(),id,type:tag==='button'?'button':'',dataset:{},disabled:false,hidden:false,value:'',textContent:'',listeners:new Map(),
   addEventListener(event,fn){this.listeners.set(event,fn);},setAttribute(key,value){this[key]=value;},focus(){},scrollIntoView(){},
   closest(selector){if(selector==='button')return this.tagName==='BUTTON'?this:null;if(selector==='#account-form'||selector==='form')return this.form||null;return null;}};
 }
 const account=element('button','cloud-account'),logout=element('button','cloud-logout'),status=element('p','cloud-status'),label=element('p','cloud-storage-label');
 logout.dataset.cloud='logout';logout.hidden=true;
 function find(selector){
  const fixed={'#cloud-account':account,'#cloud-logout':logout,'#cloud-status':status,'#cloud-storage-label':label,'#account-dialog':dialog,'#account-form':dialog?.form,'#account-feedback':dialog?.feedback};
  if(Object.hasOwn(fixed,selector))return fixed[selector]||null;
  const name=selector.match(/\[name=["']?([^\]"']+)["']?\]/)?.[1];if(name)return dialog?.form?.inputs.get(name)||null;
  if(selector==='#account-dialog [data-cloud="logout"]')return dialog?.buttons.find(button=>button.dataset.cloud==='logout')||null;
  return null;
 }
 function createDialog(){
  const d=element('dialog','account-dialog');d.open=false;d.showModal=()=>d.open=true;d.close=()=>d.open=false;d.querySelector=find;
  Object.defineProperty(d,'innerHTML',{get(){return d.html||'';},set(html){
   d.html=html;d.buttons=[];d.form=null;d.feedback=null;
   const formHTML=html.match(/<form\b[^>]*id="account-form"[^>]*>([\s\S]*?)<\/form>/)?.[1];
   if(formHTML!==undefined){
    const form=element('form','account-form');form.inputs=new Map();
    for(const match of formHTML.matchAll(/<input\b([^>]*)>/g)){
     const attrs=attributes(match[1]),input=Object.assign(element('input'),attrs);input.value=attrs.value||'';input.form=form;input.validity={valid:true};input.checked=Object.hasOwn(attrs,'checked');form.inputs.set(input.name,input);
    }
    form.querySelector=selector=>selector==='button[type=submit]'?form.submit:find(selector);form.querySelectorAll=()=>[...form.inputs.values()];d.form=form;
   }
   for(const match of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)){
    const attrs=attributes(match[1]),button=Object.assign(element('button'),attrs);button.textContent=decode(match[2]);
    if(attrs['data-auth-tab'])button.dataset.authTab=attrs['data-auth-tab'];if(attrs['data-cloud'])button.dataset.cloud=attrs['data-cloud'];
    if(button.type==='submit'&&d.form){button.form=d.form;d.form.submit=button;}d.buttons.push(button);
   }
   if(html.includes('id="account-feedback"')){d.feedback=element('p','account-feedback');d.feedback.hidden=true;}
  }});return d;
 }
 const document={querySelector:find,querySelectorAll:selector=>selector==='[data-auth-tab]'?dialog?.buttons.filter(b=>b.dataset.authTab)||[]:[],
  createElement(tag){assert.equal(tag,'dialog');dialog=createDialog();return dialog;},body:{append(){}}};
 function request(data){const builder={setHeader(){return builder;},then(ok,fail){return Promise.resolve({data,error:null}).then(ok,fail);}};return builder;}
 const responses={resend:async()=>({error:null}),signUp:async()=>({data:{user:{id:'masked-fixture',identities:[]},session:null},error:null}),signInWithPassword:async()=>({data:{},error:null}),resetPasswordForEmail:async()=>({error:null}),updateUser:async()=>({error:null})};
 const auth={onAuthStateChange(fn){authCallback=fn;},async initialize(){initializations++;if(authEvent)authCallback(authEvent,current);return {error:initError};},
  async getSession(){sessionReads++;return {data:{session:current},error:sessionError};},async signOut(){calls.push({name:'signOut'});return {error:null};}};
 for(const name of Object.keys(responses))auth[name]=(...args)=>{calls.push({name,args:copy(args)});return responses[name](...args);};
 const client={auth,rpc(name){return request(name==='trainer_account_info'?{isAdmin:false}:{});},from(){const chain={select:()=>chain,eq:()=>chain,order:()=>chain,range:()=>request(current?[{item_key:'note:q',revision:1,body:{text:'이미 저장된 회원 메모'}}]:[])};return chain;}};
 const context={console:{log:(...args)=>logs.push(args),warn:(...args)=>logs.push(args),error:(...args)=>logs.push(args)},crypto,structuredClone,document,location,history,URL,URLSearchParams,navigator:{onLine:true},
  localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},
  setTimeout(fn,delay){const id=++sequence;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id),
  FormData:class{constructor(form){this.form=form;}get(name){const input=this.form.inputs.get(name);return input&&input.type!=='checkbox'?input.value:input?.checked?'on':null;}},
  supabase:{createClient(){if(clearOnCreate)location.hash='';return client;}},CloudCore:C,
  TRAINER_CLOUD_CONFIG:{enabled:true,url:'https://project.example.invalid',publishableKey:'invalid-public-fixture',publicSignupReady:true,adminEmail:'admin@example.invalid',redirectUrl:base,consentVersion:'fixture-v1'}};
 context.window=context;context.addEventListener=()=>{};vm.createContext(context);vm.runInContext(source,context);
 async function flush(){for(let round=0;round<12;round++){const pending=[...timers].filter(([,t])=>t.delay===0);if(!pending.length)return;for(const [id,timer] of pending){timers.delete(id);await timer.fn();}}throw Error('Unexpected repeating immediate timer');}
 return {api:context.TrainerCloud,context,storage,guestRaw,location,history,calls,logs,responses,account,logout,
  async init(){await context.TrainerCloud.init([{id:'q'}]);await flush();},flush,
  async emitAuth(event){authCallback(event,current);await flush();},
  get dialog(){return dialog;},get form(){return dialog?.form;},get feedback(){return dialog?.feedback;},get initializations(){return initializations;},get sessionReads(){return sessionReads;},
  field(name){return dialog?.form?.inputs.get(name)||null;},ui(){return (dialog?.html||'')+'\n'+(dialog?.feedback?.hidden?'':dialog?.feedback?.textContent||'');},
  async tab(name){const button=dialog?.buttons.find(b=>b.dataset.authTab===name);assert(button,'missing '+name+' tab');await dialog.listeners.get('click')({target:button,preventDefault(){}});},
  submit(){assert(dialog?.form,'an auth form must be visible');return dialog.listeners.get('submit')({target:dialog.form,preventDefault(){}});}
 };
}

(async()=>{
 // The SDK can erase the callback fragment before initialization returns. The app
 // must already have remembered the flow and still announce successful confirmation.
 for(const type of ['signup','email']){
  const h=harness({url:callback(type),session:member,clearOnCreate:true,authEvent:'SIGNED_IN'});await h.init();
  assert.equal(h.api.accountId(),'member-a');assert.equal(h.dialog.open,true);assert.match(h.ui(),/이메일 인증과 로그인이 완료/);
  assert.equal(h.field('password'),null);assert.equal(h.initializations,1);assert.equal(h.sessionReads,1);assert.equal(h.location.hash,'');assert.equal(h.location.search,'?campaign=keep');assert.doesNotMatch(h.ui(),new RegExp(marker));
 }
 // Ordinary guest/restored-session visits do not unexpectedly open an auth dialog.
 for(const session of [null,member]){
  const h=harness({session,url:base+'?campaign=keep#section=keep'});await h.init();
  assert.equal(h.api.loggedIn(),!!session);assert.equal(h.dialog,undefined);assert.equal(h.location.hash,'#section=keep');
 }
 // Recovery is separate from signup confirmation, including initial-session ordering.
 {
  const h=harness({url:callback('recovery'),session:member,clearOnCreate:true});await h.init();
  assert.equal(h.dialog.open,true);assert.match(h.ui(),/새 비밀번호 설정/);assert(h.field('password'));assert.equal(h.field('email'),null);assert.equal(h.form.submit.textContent,'새 비밀번호 저장');
  await h.emitAuth('PASSWORD_RECOVERY');assert.equal(h.api.accountId(),'member-a');assert.equal(h.form.submit.textContent,'새 비밀번호 저장');assert.equal(h.field('email'),null);
 }
 // Reproduce the real SDK contract: initialization reports an expired callback,
 // while getSession succeeds with no session and does not repeat that error.
 {
  const h=harness({url:errorLink(),initError:expired});await h.init();
  assert.equal(h.initializations,1);assert.equal(h.sessionReads,1);assert.equal(h.api.loggedIn(),false);assert.equal(h.dialog.open,true);assert.match(h.feedback.textContent,/만료되었거나 이미 사용/);assert.match(h.feedback.textContent,/재발송/);assert.equal(h.form.submit.textContent,'로그인');
  assert.equal(h.location.search,'?campaign=keep');assert.equal(h.location.hash,'#section=keep');assert.equal(h.storage.get('motionnote.study.v1'),h.guestRaw);
 }
 // A bad link must not discard a separately valid logged-in account or its data.
 {
  const h=harness({url:errorLink(),initError:expired,session:member});await h.init();
  assert.equal(h.api.accountId(),'member-a');assert.equal(h.api.readState().notes.q,'이미 저장된 회원 메모');assert.equal(h.logout.hidden,false);assert.match(h.ui(),/만료되었거나 이미 사용/);assert.match(h.ui(),/현재 로그인된 계정/);assert.equal(h.calls.filter(c=>c.name==='signOut').length,0);assert.equal(h.storage.get('motionnote.study.v1'),h.guestRaw);
 }
 // Do not render remote HTML, raw callback descriptions, or fixture token strings.
 // Check both returned initialization errors and getSession-only errors.
 for(const stage of ['initialize','getSession']){
  const malicious={name:'AuthImplicitGrantRedirectError',message:'<img src=x onerror=alert(1)> 한국어 '+marker,details:{code:'unknown-fixture'}};
  const h=harness({url:errorLink(malicious.message),...(stage==='initialize'?{initError:malicious}:{sessionError:malicious})});await h.init();
  assert.equal(h.dialog.open,true);assert.equal(h.form.submit.textContent,'로그인');assert.match(h.feedback.textContent,/이 링크로 로그인을 완료하지 못/);
  assert.doesNotMatch(h.ui(),/PRIVATE_CALLBACK_FIXTURE|onerror=alert|&lt;img|<img/);assert.doesNotMatch(JSON.stringify(h.logs),new RegExp(marker));
  assert.equal(h.location.search,'?campaign=keep');assert.equal(h.location.hash,'#section=keep');
 }
 // Query and mixed query/hash callbacks retain ordinary navigation parameters.
 for(const hash of ['section=keep','section=keep&error_description='+marker]){
  const h=harness({url:base+'?campaign=keep&error=access_denied&error_code=otp_expired#'+hash,initError:expired});await h.init();
  assert.match(h.feedback.textContent,/만료되었거나 이미 사용/);assert.equal(h.location.search,'?campaign=keep');assert.equal(h.location.hash,'#section=keep');
 }
 // A resend is its own email-only request. Switching tabs must carry the user's
 // actual edited value across newly rendered form nodes, not a shared test object.
 {
  const h=harness();await h.init();h.api.showAccount();h.field('email').value='reader@example.invalid';await h.tab('signup');
  assert.equal(h.field('email').value,'reader@example.invalid');h.field('password').value='invalid-password-fixture';await h.tab('resend');
  assert.equal(h.field('email').value,'reader@example.invalid');assert.equal(h.field('password'),null);assert.equal(h.field('consent'),null);assert.equal(h.form.submit.textContent,'인증 메일 다시 받기');
  h.field('email').value='updated@example.invalid';await h.tab('reset');assert.equal(h.field('email').value,'updated@example.invalid');await h.tab('resend');
  const gate=deferred();h.responses.resend=()=>gate.promise;const first=h.submit(),button=h.form.submit;
  assert.equal(h.calls.length,1);assert.deepEqual(h.calls[0],{name:'resend',args:[{type:'signup',email:'updated@example.invalid',options:{emailRedirectTo:base}}]});assert.equal(button.disabled,true);
  await h.submit();await h.tab('signup');assert.equal(h.calls.length,1);assert.equal(h.form.submit,button,'a busy tab click must not replace the form');
  gate.resolve({error:{code:'over_email_send_rate_limit',message:'fixture rate limit'}});await first;
  assert.equal(button.disabled,false);assert.match(h.feedback.textContent,/메일 발송 한도/);assert.equal(h.field('email').value,'updated@example.invalid');assert.equal(h.field('password'),null);
  h.responses.resend=async()=>({error:null});await h.submit();assert.equal(h.calls.length,2);assert.match(h.feedback.textContent,/재발송을 요청/);assert.match(h.feedback.textContent,/이미 인증.*로그인/);assert.equal(h.form.submit.disabled,false);
  await h.tab('login');assert.equal(h.field('email').value,'updated@example.invalid');
 }
 // A non-error signup response without a session is not proof of a new account.
 // Keep the existing-account login/reset guidance, rather than auto-login.
 {
  const h=harness();await h.init();h.api.showAccount();await h.tab('signup');h.field('email').value='existing@example.invalid';h.field('password').value='invalid-password-fixture';h.field('consent').checked=true;
  await h.submit();assert.equal(h.calls[0].name,'signUp');assert.equal(h.api.loggedIn(),false);assert.match(h.feedback.textContent,/이미 가입한 이메일.*로그인.*비밀번호 찾기/);assert.equal(h.field('email').value,'existing@example.invalid');assert.equal(h.field('password').value,'');
 }
 console.log('PASS: signup/recovery callbacks, silent-expiry feedback, valid-session retention, sanitized URL/errors, email-only resend, tab email retention, duplicate/error retry, existing-account guidance');
})().catch(error=>{console.error(error);process.exitCode=1;});
