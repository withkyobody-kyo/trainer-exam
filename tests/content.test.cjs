const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const Core=require('../js/core.js');
const code=fs.readFileSync(require('node:path').join(__dirname,'../js/content.js'),'utf8');
const body={answer:[2],answerStatus:'created',answerReference:'교재 확인',explanation:{summary:'운영자 해설',choices:['a','b','c','d'],status:'reviewed',references:[{title:'자료',url:'https://example.com/book'}]}};
let rows=[],fail=false,gets=0;const storage=new Map();
const context={Core,Map,Set,Error,JSON,Number,Array,Object,Promise,AbortController,setTimeout,clearTimeout,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},TRAINER_CLOUD_CONFIG:{enabled:true,url:'https://example.invalid',publishableKey:'public'},supabase:{createClient:()=>({rpc:async(name)=>{if(fail)return {error:{}};if(name==='trainer_content_index')return {data:rows};gets++;return {data:{revision:3,body}};}})},document:{dispatchEvent:()=>{}},CustomEvent:class {}};
context.window=context;vm.createContext(context);vm.runInContext(code,context);
(async()=>{
 const api=context.TrainerContent,q={id:'q',answer:[1],source:{status:'created',file:'original'},explanation:{summary:'원문',choices:[]}};
 const bad=[{...body,answer:[0]},{...body,answer:[1,1]},{...body,answer:null},{...body,answerStatus:'missing'},{...body,explanation:{...body.explanation,references:[{title:'x',url:'javascript:alert(1)'}]}}];
 for(const b of bad)assert.throws(()=>api.validate(b));
 rows=[{question_id:'q',revision:3,published_at:'2026-12-11',body}];await api.refresh([q]);assert.equal(q.answer[0],2);assert.equal(q.contentRevision,3);assert.equal(q.source.file,'original');assert.equal(q.explanation.summary,'원문');
 const [a,b]=await Promise.all([api.load(q),api.load(q)]);assert.equal(a.summary,'운영자 해설');assert.equal(b.summary,a.summary);assert.equal(gets,1);
 rows=[{question_id:'q',revision:4,body:{...body,answer:[3]}},{question_id:'q',revision:-1,body}];await assert.rejects(()=>api.refresh([q]));assert.equal(q.answer[0],2);
 fail=true;await api.refresh([q]);assert.equal(q.answer[0],2);assert.ok(api.notice());assert.equal(storage.has('motionnote.study.v1'),false);
 console.log('PASS: content validation, unsafe URLs, atomic index updates, versioned lazy loading, request dedupe, offline cache and separate learning storage');
})().catch(e=>{console.error(e);process.exitCode=1;});
