// Exercise production handlers with a tiny replace-on-render DOM and deterministic timers.
// No browser, network, real accounts, or credentials are used.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ReviewCore=require('../js/review-core.js'),CloudCore=require('../js/cloud-core.js');
const app=fs.readFileSync(path.join(__dirname,'../js/app.js'),'utf8');
const review=fs.readFileSync(path.join(__dirname,'../js/review-ui.js'),'utf8');
const clone=x=>JSON.parse(JSON.stringify(x));
function slice(source,from,to){const a=source.indexOf(from),b=to?source.indexOf(to,a):source.length;assert(a>=0&&b>a,`source slice: ${from}`);return source.slice(a,b);}
const production=[
 slice(app,'function save(){','function toast('),
 slice(app,'function render(){','\nasync function begin('),
 slice(review,'function updateReflectionField(','document.addEventListener(\'click\''),
 slice(app,"document.addEventListener('click',","document.addEventListener('change',"),
 slice(app,"document.addEventListener('input',","document.addEventListener('keydown',"),
 slice(review,"document.addEventListener('input',","document.addEventListener('toggle',"),
 app.split('\n').find(line=>line.startsWith("document.addEventListener('explanations-loaded',")),
 slice(app,'window.TrainerCloud?.attach({')
].join('\n');
function harness({search=null,remoteOnSync=false}={}){
 let clock=0,sequence=0,renders=0,syncs=0,bridge,context;
 const timers=new Map(),handlers=new Map(),windowHandlers=new Map(),nodes=new Map(),saved=[];
 const body={tagName:'BODY',isConnected:true},indicator={textContent:''},date={textContent:''};
 const add=(map,type,fn)=>map.set(type,[...(map.get(type)||[]),fn]);
 const main={tagName:'MAIN',id:'main',isConnected:true};
 function field(id,tagName='TEXTAREA',dataset={templateField:'memo',noteId:'q'},value=''){
  const el={id,tagName,type:tagName==='INPUT'?'search':'textarea',dataset:{...dataset},value,isConnected:true,selectionStart:value.length,selectionEnd:value.length,selectionDirection:'none',disabled:false,
   closest(selector){if(selector==='#main')return this.isConnected?main:null;if(selector==='button,a')return this.tagName==='BUTTON'?this:null;return null;},
   focus(){document.activeElement=this;},setSelectionRange(start,end,direction){this.selectionStart=start;this.selectionEnd=end;this.selectionDirection=direction;},
   removeAttribute(){},setAttribute(){},classList:{contains:()=>false}};
  nodes.set(id,el);return el;
 }
 function replaceMain(){
  renders++;for(const el of nodes.values())el.isConnected=false;nodes.clear();document.activeElement=body;
  if(context.view==='home')return;
  if(search)field(search,'INPUT',{},context.listSearch);
  else field('editor','TEXTAREA',{templateField:'memo',noteId:'q'},ReviewCore.template(context.state.notes.q||'').memo);
  field('next','BUTTON',{reviewJump:'1'});
 }
 Object.defineProperty(main,'innerHTML',{set:replaceMain,get:()=>''});
 const document={activeElement:body,querySelector(selector){if(selector==='#main')return main;if(selector==='#note-save-status')return indicator;if(selector==='#top-date')return date;return nodes.get(selector.slice(1))||null;},addEventListener:(type,fn)=>add(handlers,type,fn)};
 const view=()=>'';
 context={console,ReviewCore,document,state:{...CloudCore.fresh(),notes:{}},STORE:'test',storageMessage:'',saveTimer:null,listSearch:'',listPage:1,view:search==='wrong-search'?'wrong':search?'bookmarks':'review',reviewOrigin:'wrong',reviewIndex:0,historyId:null,reviewSession:{ids:['q','next']},cloudAction:false,form:{subjects:['운동생리학']},CONFIG:{health:{subjects:['운동생리학']},sports:{subjects:['체육학']}},defaultState:CloudCore.fresh,
  setTimeout(fn,delay=0){const id=++sequence;timers.set(id,{fn,at:clock+delay});return id;},clearTimeout:id=>timers.delete(id),
  $:selector=>document.querySelector(selector),$$:()=>[],toast(){},esc:String,updateNav(){},drawCurrentImage(){},updateWrongSelection(){},resetWrongFilters(){},resetHistoryFilters(){},home:view,wrongNotebook:view,collection:view,historyPage:view,guidePage:view,dataPage:view,studyPage:view,resultPage:view,wrongAnalysisPage:view,reviewPage:view};
 context.window=context;context.scrollTo=()=>{};context.addEventListener=(type,fn)=>add(windowHandlers,type,fn);
 context.TrainerCloud={attach(value){bridge=value;},saveState(state){saved.push(clone(state));},loggedIn:()=>true,sync(){syncs++;if(remoteOnSync&&saved.length&&!bridge.isEditing())bridge.apply(clone(saved.at(-1)));return Promise.resolve(true);}};
 context.wrongFilterChanged=focus=>{context.render();document.querySelector(focus)?.focus();};
 vm.createContext(context);vm.runInContext(production,context);
 const editor=search?field(search,'INPUT',{},''):field('editor');field('next','BUTTON',{reviewJump:'1'});editor.focus();
 function emit(type,target=editor,extra={}){if(target?.isConnected===false)return;for(const fn of handlers.get(type)||[])fn({target,...extra});}
 function advance(ms=0){const until=clock+ms;let turns=0;for(;;){const next=[...timers].filter(([,t])=>t.at<=until).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!next)break;assert(++turns<100,'timers must settle');const [id,task]=next;clock=task.at;timers.delete(id);task.fn();}clock=until;}
 return {context,editor,nodes,body,document,saved,emit,advance,bridge:()=>bridge,get renders(){return renders;},get syncs(){return syncs;},memo:()=>ReviewCore.template(context.state.notes.q||'').memo,storedMemo:()=>saved.length?ReviewCore.template(saved.at(-1).notes.q||'').memo:null};
}
(async()=>{
 // A late explanation response cannot replace a focused note or its active IME composition.
 {
  const h=harness(),el=h.editor;el.value='근';h.emit('input',el);h.emit('explanations-loaded');
  assert.equal(h.renders,0);assert.equal(h.document.activeElement,el);assert(el.isConnected);
  h.emit('compositionstart',el);el.value='근수';h.emit('input',el,{isComposing:true});h.emit('explanations-loaded');h.advance(250);
  assert.equal(h.renders,0);assert.equal(h.document.activeElement,el);assert(el.isConnected);
  el.value='근수축';h.emit('compositionend',el);h.emit('input',el,{isComposing:false});h.advance(250);
  assert.equal(h.storedMemo(),'근수축');assert.equal(h.document.activeElement,el);
 }
 // Some browsers blur before compositionend. Keep the node until the final syllable is captured,
 // and persist that final value before a deferred cloud refresh can replay the saved snapshot.
 {
  const h=harness({remoteOnSync:true}),el=h.editor;h.emit('compositionstart',el);el.value='근수ㅊ';h.emit('input',el,{isComposing:true});
  h.document.activeElement=h.body;h.emit('focusout',el);h.emit('explanations-loaded');h.advance(0);
  assert.equal(h.renders,0);assert(el.isConnected);assert(h.bridge().isEditing());
  el.value='근수축';h.emit('compositionend',el);h.advance(0);
  assert.equal(h.memo(),'근수축','a refresh after compositionend must not restore the pre-composition value');
  h.advance(250);assert.equal(h.storedMemo(),'근수축');assert(h.syncs>0);
 }
 // Pointerup is followed by promise callbacks before click; the original target must survive.
 {
  const h=harness(),next=h.nodes.get('next');h.emit('pointerdown',next);h.document.activeElement=next;h.emit('focusout',h.editor);h.emit('pointerup',next);
  await Promise.resolve();h.emit('explanations-loaded',next);
  assert.equal(h.renders,0);assert(next.isConnected);assert(h.bridge().isEditing());
  h.emit('click',next);assert.equal(h.context.reviewIndex,1,'one click must reach the next-question handler');assert.equal(h.renders,1);
  h.advance(0);assert.equal(h.renders,1,'deferred explanation refresh must not repeat a completed navigation');
 }
 // Support both IME orders: compositionend with a final input event, or without one.
 for(const search of ['wrong-search','list-search'])for(const finalInput of [true,false]){
  const h=harness({search}),el=h.editor;h.emit('compositionstart',el);
  for(const value of ['운','운동생리','운동생리학']){el.value=value;el.selectionStart=el.selectionEnd=value.length;h.emit('input',el,{isComposing:true});assert.equal(h.renders,0);assert.equal(h.document.activeElement,el);}
  h.emit('compositionend',el);if(finalInput)h.emit('input',el,{isComposing:false});h.advance(0);
  assert.equal(h.renders,1);assert.equal(h.context.listSearch,'운동생리학');const current=h.nodes.get(search);assert.equal(current.value,'운동생리학');assert.equal(h.document.activeElement,current);assert.equal(current.selectionStart,5);
 }
 // Clicking the next question flushes the last character before replacing the editor.
 {
  const h=harness(),el=h.editor,next=h.nodes.get('next');el.value='최종 메모';h.emit('input',el);assert.equal(h.saved.length,0);
  h.emit('pointerdown',next);h.document.activeElement=next;h.emit('focusout',el);
  assert.equal(h.storedMemo(),'최종 메모');h.emit('pointerup',next);h.emit('click',next);assert.equal(h.context.reviewIndex,1);
  h.advance(500);assert.equal(h.saved.length,1,'blur must cancel the old delayed note save');assert.equal(h.storedMemo(),'최종 메모');
 }
 // Account changes must bypass text protection and cancel the previous account's delayed save.
 {
  const h=harness(),el=h.editor;h.emit('compositionstart',el);el.value='이전 계정 메모';h.emit('input',el,{isComposing:true});h.emit('explanations-loaded');
  const next={...CloudCore.fresh(),notes:{q:ReviewCore.updateTemplate('','memo','새 계정 메모')}};
  h.bridge().apply(next,true);assert.equal(h.renders,1);assert.equal(el.isConnected,false);assert.equal(h.context.view,'home');assert.equal(h.memo(),'새 계정 메모');assert.equal(h.bridge().isEditing(),false);
  h.advance(500);assert.equal(h.saved.length,0);assert.equal(h.memo(),'새 계정 메모');
 }
 console.log('PASS: focused note/IME preservation, blur-before-compositionend, pointerup-to-click ordering, Korean search composition, blur save flush, account-change isolation');
})().catch(error=>{console.error(error);process.exitCode=1;});
