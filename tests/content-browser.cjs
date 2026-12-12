// Run with a local web server and Playwright. The administrator connection is a fixture.
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const base=process.env.TRAINER_TEST_URL||'http://127.0.0.1:8765';
const stub=`window.fixtureUser=window.fixtureInitialUser;window.fixtureAuthCallbacks=[];window.fixtureSwitchAccount=(id,email)=>{window.fixtureUser=id?{id,email}:null;for(const cb of window.fixtureAuthCallbacks)cb(id?'SIGNED_IN':'SIGNED_OUT',window.fixtureUser?{user:window.fixtureUser}:null);};window.supabase={createClient:()=>({auth:{initialize:async()=>({}),getSession:async()=>({data:{session:window.fixtureUser?{user:window.fixtureUser}:null}}),onAuthStateChange:fn=>{window.fixtureAuthCallbacks.push(fn);return {data:{subscription:{unsubscribe(){}}}};}},from:()=>{const c={select:()=>c,eq:()=>c,order:()=>c,range:async()=>({data:[]})};return c;},rpc:async(name,p)=>{
 window.fixtureCalls??=[];window.fixtureCalls.push({name,p});window.fixtureReview??={revision:0,publishedRevision:0,draft:null,published:null,note:'',history:[]};const r=window.fixtureReview;
 if(name==='trainer_account_info')return {data:{isAdmin:true,userId:window.fixtureUser.id,email:window.fixtureUser.email}};
 if(name==='trainer_progress')return {data:{}};
 if(name==='trainer_admin_stats')return {data:{rows:[],minimum:50,generatedAt:'2026-12-11'}};
 if(name==='trainer_content_index'&&window.fixtureHoldIndex)return new Promise(resolve=>window.fixtureReleaseIndex=()=>resolve({data:[]}));
 if(name==='trainer_content_index')return {data:r.published?[{question_id:r.id,revision:r.publishedRevision,published_at:'2026-12-11',body:r.published}]:[]};
 if(name==='trainer_content_get')return {data:{revision:r.publishedRevision,body:r.published}};
 if(name==='trainer_content_admin_get'){if(window.fixtureHoldAdminGet)return new Promise(resolve=>{const snapshot=structuredClone(r);window.fixtureReleaseAdminGet=()=>resolve({data:snapshot});});return {data:structuredClone(r)};}
 if(name==='trainer_content_admin_save'){if(window.fixtureConflict)return {data:{status:'conflict'}};r.revision++;r.draft=p.p_body;r.note=p.p_note;r.id=p.p_question_id;if(p.p_publish){r.published=structuredClone(p.p_body);r.published.explanation.status='reviewed';r.publishedRevision=r.revision;}return {data:{status:'saved',revision:r.revision,publishedRevision:r.publishedRevision}};}
 if(name==='trainer_mark_seen')return {data:null};return {data:null};}})};`;
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.TRAINER_BROWSER_PATH?{executablePath:process.env.TRAINER_BROWSER_PATH}:{})});
 try{const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 let initialUser={id:'fixture-admin',email:'withkyobody@gmail.com'};
 await page.route('**/js/vendor/supabase.js',r=>r.fulfill({contentType:'text/javascript',body:'window.fixtureInitialUser='+JSON.stringify(initialUser)+';'+stub}));
 await page.goto(base+'/answers.html');await page.waitForSelector('.question-row');await page.locator('[name=type]').selectOption('창작 예상문제');await page.locator('#library-filter button').click();await page.locator('.question-row').first().click();await page.locator('#edit-answer').click();
 await page.locator('[name=summary]').fill('수정 해설 <script>alert(1)</script>');await page.locator('[name=answerReference]').fill('공식 자료 확인');await page.locator('[name=note]').fill('정답과 해설 검수');
 await page.locator('#preview-answer').click();assert.ok((await page.locator('#editor-preview').innerText()).includes('<script>'));assert.equal(await page.locator('#editor-preview script').count(),0);
 await page.locator('#content-editor button[type=submit]').click();await page.waitForFunction(()=>document.querySelector('#editor-status').textContent.includes('초안을 저장'));
 assert.equal(await page.evaluate(()=>window.fixtureReview.published),null);
 await page.locator('#publish-answer').click();await page.waitForSelector('#edit-answer');assert.ok((await page.locator('#answer-detail').innerText()).includes('운영자 검수 공개'));assert.ok((await page.locator('#answer-detail').innerText()).includes('수정 해설'));
 await page.locator('#edit-answer').click();await page.evaluate(()=>window.fixtureConflict=true);await page.locator('[name=summary]').fill('충돌 시 유지할 초안');await page.locator('#content-editor button[type=submit]').click();await page.waitForFunction(()=>document.querySelector('#editor-status').textContent.includes('다른 창'));
 assert.equal(await page.locator('[name=summary]').inputValue(),'충돌 시 유지할 초안');
 for(const width of [390,320]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'mobile overflow '+width);}
 await page.screenshot({path:'/private/tmp/trainer-editor-mobile.png',fullPage:true});
 await page.evaluate(()=>window.fixtureSwitchAccount('ordinary','ordinary@example.invalid'));
 await page.waitForFunction(()=>document.querySelector('#library-status').textContent.includes('ordinary@example.invalid'));
 assert.equal(await page.locator('#content-editor').count(),0);assert.equal(await page.locator('#edit-answer').count(),0);
 assert.equal(await page.locator('.question-row').count(),0);assert.equal(await page.locator('#answer-library').isVisible(),false);assert.equal(await page.locator('#answer-detail').innerText(),'');
 const callsBefore=await page.evaluate(()=>fixtureCalls.filter(c=>c.name==='trainer_content_admin_save').length);
 assert.match(await page.evaluate(async()=>{try{await TrainerCloud.adminRpc('trainer_content_admin_save',{});return 'allowed';}catch(e){return e.message;}}),/운영자/);
 assert.equal(await page.evaluate(()=>fixtureCalls.filter(c=>c.name==='trainer_content_admin_save').length),callsBefore);
 await page.evaluate(()=>window.fixtureSwitchAccount('fixture-admin','withkyobody@gmail.com'));
 await page.waitForFunction(()=>document.querySelector('#library-status').textContent.includes('운영자 ·'));
 await page.locator('.question-row').first().click();await page.waitForSelector('#edit-answer');
 await page.evaluate(()=>window.fixtureHoldAdminGet=true);await page.locator('#edit-answer').click();await page.waitForFunction(()=>!!window.fixtureReleaseAdminGet);
 await page.evaluate(()=>window.fixtureSwitchAccount('ordinary','ordinary@example.invalid'));
 await page.waitForFunction(()=>document.querySelector('#library-status').textContent.includes('ordinary@example.invalid'));
 await page.evaluate(()=>window.fixtureReleaseAdminGet());assert.equal(await page.locator('#content-editor').count(),0);
 await page.evaluate(()=>window.fixtureSwitchAccount('fixture-admin','withkyobody@gmail.com'));await page.waitForSelector('.question-row');
 await page.evaluate(()=>window.fixtureHoldIndex=true);await page.locator('.question-row').first().click();await page.waitForFunction(()=>!!window.fixtureReleaseIndex);
 await page.evaluate(()=>window.fixtureSwitchAccount('ordinary','ordinary@example.invalid'));await page.waitForFunction(()=>document.querySelector('#library-status').textContent.includes('ordinary@example.invalid'));
 await page.evaluate(()=>window.fixtureReleaseIndex());assert.equal(await page.locator('#answer-library').isVisible(),false);assert.equal(await page.locator('#answer-detail').innerText(),'');
 for(const user of [null,{id:'ordinary',email:'ordinary@example.invalid'}]){
  initialUser=user;await page.goto(base+'/answers.html?q=health-2025-001');await page.waitForFunction(()=>document.querySelector('#library-status').textContent.includes('이 페이지는 운영자만'));
  assert.equal(await page.locator('.question-row').count(),0);assert.equal(await page.locator('#answer-library').isVisible(),false);assert.equal(await page.locator('#library-access').isVisible(),true);
  assert.equal(await page.evaluate(()=>(window.fixtureCalls||[]).some(c=>c.name.startsWith('trainer_content_'))),false);
 }
 await page.setViewportSize({width:1280,height:900});await page.goto(base+'/');await page.waitForSelector('[data-action=start]');assert.equal(await page.locator('#answer-library-link').isVisible(),false);
 await page.locator('#qtype').selectOption('sample');await page.locator('[data-action=start]').click();await page.locator('[data-choice]').first().click();await page.locator('[data-action=check]').click();await page.waitForSelector('.explanation');assert.ok((await page.locator('.explanation').innerText()).includes('해설'));
 await page.evaluate(()=>window.fixtureSwitchAccount('fixture-admin','withkyobody@gmail.com'));await page.waitForSelector('#answer-library-link');
 await page.evaluate(()=>window.fixtureSwitchAccount(null,null));await page.waitForFunction(()=>!TrainerCloud.loggedIn());assert.equal(await page.locator('#answer-library-link').isVisible(),false);
 initialUser={id:'fixture-admin',email:'withkyobody@gmail.com'};
 await page.goto(base+'/admin.html');await page.waitForFunction(()=>document.querySelector('#stats-status').textContent.includes('최소 50명'));
 assert.equal(await page.locator('#minimum-form').isVisible(),true);
 await page.evaluate(()=>window.fixtureSwitchAccount('ordinary','ordinary@example.invalid'));
 await page.waitForFunction(()=>TrainerCloud.accountId()==='ordinary');
 assert.equal(await page.locator('#minimum-form').isVisible(),false);assert.equal(await page.locator('#stats-table').innerText(),'');
 await page.locator('#stats-form button').click();await page.waitForFunction(()=>document.querySelector('#stats-status').textContent.includes('운영자 계정만'));
 assert.equal(await page.locator('#minimum-form').isVisible(),false);
 assert.deepEqual(errors,[]);
 console.log('PASS: browser filters, source viewer, administrator editor, escaped preview, draft-only save, publish display, preserved conflicting draft, 390/320px layout, owner-only menu and direct URLs, ordinary-member post-answer explanations, immediate library removal and stale owner responses');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
