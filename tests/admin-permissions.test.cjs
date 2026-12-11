const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const C=require('../js/cloud-core.js'),source=fs.readFileSync(require('node:path').join(__dirname,'../js/cloud.js'),'utf8');
const tick=()=>new Promise(setImmediate);
function harness(email='withkyobody@gmail.com'){
 let user={id:'owner',email},callback,hold=false,identityMismatch=false;const pending=[],calls=[],timers=[],storage=new Map();
 const session=()=>user?{user,access_token:'token-'+user.id}:null;
 const client={auth:{initialize:async()=>({}),getSession:async()=>({data:{session:session()}}),onAuthStateChange:fn=>callback=fn},
  rpc(name,args){const token=user?.id;const req={setHeader(){return req;},then(ok,no){calls.push(name);const info={isAdmin:true,userId:identityMismatch?'wrong':token,email:'withkyobody@gmail.com'};return (name==='trainer_account_info'&&hold?new Promise(resolve=>pending.push(()=>resolve({data:info}))):Promise.resolve({data:name==='trainer_account_info'?info:{}})).then(ok,no);}};return req;},
  from(){const c={select:()=>c,eq:()=>c,order:()=>c,range:()=>{const r={setHeader:()=>r,then:ok=>Promise.resolve({data:[]}).then(ok)};return r;}};return c;}};
 const context={console,crypto,structuredClone,CloudCore:C,supabase:{createClient:()=>client},TRAINER_CLOUD_CONFIG:{enabled:true,url:'test',publishableKey:'public'},document:{querySelector:()=>null},navigator:{onLine:true},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},setTimeout:(fn,ms)=>{const t={fn,ms};timers.push(t);return t;},clearTimeout:()=>{}};
 context.window=context;context.addEventListener=()=>{};vm.createContext(context);vm.runInContext(source,context);
 return {api:context.TrainerCloud,calls,pending,async init(){await context.TrainerCloud.init([]);},hold:()=>hold=true,mismatch:()=>identityMismatch=true,change(id,email,event='SIGNED_IN'){user=id?{id,email}:null;callback(event,session());for(const t of timers.splice(0))if(t.ms===0)t.fn();}};
}
(async()=>{
 const ordinary=harness('other@example.invalid');await ordinary.init();assert.equal(ordinary.api.isAdmin(),false);await assert.rejects(()=>ordinary.api.adminRpc('trainer_content_admin_save',{}),/운영자/);assert.equal(ordinary.calls.includes('trainer_content_admin_save'),false);
 const owner=harness();await owner.init();assert.equal(owner.api.isAdmin(),true);await owner.api.adminRpc('trainer_content_admin_get',{});assert.ok(owner.calls.includes('trainer_content_admin_get'));
 owner.mismatch();assert.equal(await owner.api.refreshAdmin(),false,'identity mismatch must deny');
 const stale=harness();await stale.init();const changes=[];stale.api.onAccountChange(value=>changes.push(value));stale.hold();const request=stale.api.refreshAdmin();await tick();stale.change('member','other@example.invalid');await tick();assert.equal(stale.api.isAdmin(),false);assert.equal(changes.at(-1).id,'member');stale.pending[0]();await request;assert.equal(stale.api.isAdmin(),false,'late owner response must not restore privileges');
 const email=harness();await email.init();email.change('owner','other@example.invalid','USER_UPDATED');await tick();assert.equal(email.api.isAdmin(),false);assert.equal(email.api.accountEmail(),'other@example.invalid');
 console.log('PASS: owner-only UI permissions, misleading admin flags, identity mismatch, preflight rejection, stale responses and same-ID email changes');
})().catch(e=>{console.error(e);process.exitCode=1;});
