/* Published corrections are separate from personal learning records. */
(function(root){
'use strict';
const cache=new Map(),pending=new Map(),errors=new Set();
let client,notice='';
const indexKey='trainer.content.index.v1';
function validate(body){
 if(!body||typeof body!=='object')throw Error('수정 내용을 확인해 주세요.');
 const answer=body.answer;
 if(answer!==null&&(!Array.isArray(answer)||!answer.length||answer.length>4||answer.some(n=>!Number.isInteger(n)||n<1||n>4)||new Set(answer).size!==answer.length))throw Error('정답은 1~4번 중 선택해 주세요.');
 if(!['final','preliminary','missing','created'].includes(body.answerStatus)||(answer===null)!==(body.answerStatus==='missing'))throw Error('정답 확인 상태와 선택한 번호를 확인해 주세요.');
 if(typeof body.answerReference!=='string'||body.answerReference.length>2000)throw Error('정답 확인 근거는 2,000자 이내로 입력해 주세요.');
 return {answer:answer===null?null:[...answer].sort(),answerStatus:body.answerStatus,answerReference:body.answerReference,explanation:Core.validateExplanation(body.explanation)};
}
function api(){
 if(!client){const cfg=root.TRAINER_CLOUD_CONFIG;if(!cfg?.enabled||!root.supabase)throw Error('검수 자료 서버에 연결할 수 없습니다.');
  client=root.supabase.createClient(cfg.url,cfg.publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:async(url,options={})=>{const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);try{return await fetch(url,{...options,signal:controller.signal});}finally{clearTimeout(timer);}}}});
 }return client;
}
async function read(name,args={}){const {data,error}=await api().rpc(name,args);if(error)throw Error('최신 검수 자료를 불러오지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');return data;}
async function refresh(questions){
 let rows;
 try{rows=await read('trainer_content_index');notice='';}
 catch(error){notice='최신 검수 자료를 확인하지 못해 이 기기의 이전 자료로 학습합니다. 연결 후 새로고침해 주세요.';try{rows=JSON.parse(localStorage.getItem(indexKey)||'[]');}catch{rows=[];}}
 if(!Array.isArray(rows))throw Error('검수 자료 형식이 올바르지 않습니다.');
 const byId=new Map(questions.map(q=>[q.id,q]));
 // Validate the entire response before changing any question.
 const updates=rows.map(r=>{const q=byId.get(r.question_id);if(!q)return null;
  const b=validate({...r.body,explanation:{summary:'검수 해설',choices:[]}});
  if(!Number.isSafeInteger(r.revision)||r.revision<1)throw Error('검수 버전을 확인할 수 없습니다.');
  return {q,r,b};
 }).filter(Boolean);
 for(const {q,r,b} of updates){q.answer=b.answer;q.source={...q.source,status:b.answerStatus};q.contentRevision=r.revision;q.contentPublishedAt=r.published_at;q.answerReference=b.answerReference;}
 if(!notice){try{localStorage.setItem(indexKey,JSON.stringify(rows));}catch{}}
 return rows;
}
async function load(q){
 const key=q.id+':'+q.contentRevision;if(cache.has(key))return cache.get(key);if(pending.has(key))return pending.get(key);
 const task=(async()=>{try{const r=await read('trainer_content_get',{p_question_id:q.id,p_revision:q.contentRevision});
  if(!r||r.revision!==q.contentRevision)throw Error('검수 버전을 찾을 수 없습니다.');
  const e=validate(r.body).explanation;cache.set(key,e);errors.delete(key);return e;
 }catch(error){errors.add(key);throw error;}finally{pending.delete(key);}})();pending.set(key,task);return task;
}
function get(q){
 const key=q.id+':'+q.contentRevision;if(cache.has(key))return cache.get(key);
 if(errors.has(key))return {...q.explanation,loadError:true};
 if(!pending.has(key))load(q).then(()=>document.dispatchEvent(new CustomEvent('explanations-loaded'))).catch(()=>document.dispatchEvent(new CustomEvent('explanations-loaded')));
 return {...q.explanation,loading:true};
}
function retry(q){errors.delete(q.id+':'+q.contentRevision);}
const methods={validate,refresh,load,get,retry,notice:()=>notice};
if(typeof module==='object'&&module.exports)module.exports=methods;else root.TrainerContent=methods;
})(typeof window==='object'?window:globalThis);
