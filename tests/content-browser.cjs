// Run with a local web server and Playwright. The administrator connection is a fixture.
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const base=process.env.TRAINER_TEST_URL||'http://127.0.0.1:8765';
const stub=`window.supabase={createClient:()=>({auth:{initialize:async()=>({}),getSession:async()=>({data:{session:{user:{id:'fixture-admin',email:'admin@example.invalid'}}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from:()=>{const c={select:()=>c,eq:()=>c,order:()=>c,range:async()=>({data:[]})};return c;},rpc:async(name,p)=>{
 window.fixtureCalls??=[];window.fixtureCalls.push({name,p});window.fixtureReview??={revision:0,publishedRevision:0,draft:null,published:null,note:'',history:[]};const r=window.fixtureReview;
 if(name==='trainer_account_info')return {data:{isAdmin:true}};
 if(name==='trainer_progress')return {data:{}};
 if(name==='trainer_content_index')return {data:r.published?[{question_id:r.id,revision:r.publishedRevision,published_at:'2026-12-11',body:r.published}]:[]};
 if(name==='trainer_content_get')return {data:{revision:r.publishedRevision,body:r.published}};
 if(name==='trainer_content_admin_get')return {data:structuredClone(r)};
 if(name==='trainer_content_admin_save'){if(window.fixtureConflict)return {data:{status:'conflict'}};r.revision++;r.draft=p.p_body;r.note=p.p_note;r.id=p.p_question_id;if(p.p_publish){r.published=structuredClone(p.p_body);r.published.explanation.status='reviewed';r.publishedRevision=r.revision;}return {data:{status:'saved',revision:r.revision,publishedRevision:r.publishedRevision}};}
 if(name==='trainer_mark_seen')return {data:null};return {data:null};}})};`;
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.TRAINER_BROWSER_PATH?{executablePath:process.env.TRAINER_BROWSER_PATH}:{})});
 try{const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.route('**/js/vendor/supabase.js',r=>r.fulfill({contentType:'text/javascript',body:stub}));
 await page.goto(base+'/answers.html');await page.waitForSelector('.question-row');await page.locator('[name=type]').selectOption('창작 예상문제');await page.locator('#library-filter button').click();await page.locator('.question-row').first().click();await page.locator('#edit-answer').click();
 await page.locator('[name=summary]').fill('수정 해설 <script>alert(1)</script>');await page.locator('[name=answerReference]').fill('공식 자료 확인');await page.locator('[name=note]').fill('정답과 해설 검수');
 await page.locator('#preview-answer').click();assert.ok((await page.locator('#editor-preview').innerText()).includes('<script>'));assert.equal(await page.locator('#editor-preview script').count(),0);
 await page.locator('#content-editor button[type=submit]').click();await page.waitForFunction(()=>document.querySelector('#editor-status').textContent.includes('초안을 저장'));
 assert.equal(await page.evaluate(()=>window.fixtureReview.published),null);
 await page.locator('#publish-answer').click();await page.waitForSelector('#edit-answer');assert.ok((await page.locator('#answer-detail').innerText()).includes('운영자 검수 공개'));assert.ok((await page.locator('#answer-detail').innerText()).includes('수정 해설'));
 await page.locator('#edit-answer').click();await page.evaluate(()=>window.fixtureConflict=true);await page.locator('[name=summary]').fill('충돌 시 유지할 초안');await page.locator('#content-editor button[type=submit]').click();await page.waitForFunction(()=>document.querySelector('#editor-status').textContent.includes('다른 창'));
 assert.equal(await page.locator('[name=summary]').inputValue(),'충돌 시 유지할 초안');
 for(const width of [390,320]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'mobile overflow '+width);}
 await page.screenshot({path:'/private/tmp/trainer-editor-mobile.png',fullPage:true});assert.deepEqual(errors,[]);
 console.log('PASS: browser filters, source viewer, administrator editor, escaped preview, draft-only save, publish display, preserved conflicting draft, 390/320px layout');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
