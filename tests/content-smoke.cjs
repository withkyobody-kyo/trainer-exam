// Anonymous, read-only production-compatible checks; all browser state is temporary.
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const base=process.env.TRAINER_TEST_URL||'http://127.0.0.1:8765';
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.TRAINER_BROWSER_PATH?{executablePath:process.env.TRAINER_BROWSER_PATH}:{})});
 try{const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const saved=require('../js/cloud-core.js').fresh();saved.notes.fixture='열람 제한 검사 전 임시 학습 메모';
 await page.addInitScript(state=>{if(!localStorage.getItem('motionnote.study.v1'))localStorage.setItem('motionnote.study.v1',JSON.stringify(state));},saved);
 await page.goto(base+'/');await page.waitForSelector('[data-action=start]');assert.equal(await page.locator('#answer-library-link').isVisible(),false);
 const before=await page.evaluate(()=>localStorage.getItem('motionnote.study.v1'));
 await page.goto(base+'/answers.html?q=health-2025-001');await page.waitForFunction(()=>document.querySelector('#library-status').textContent.includes('이 페이지는 운영자만'));
 assert.equal(await page.locator('#answer-library').isVisible(),false);assert.equal(await page.locator('.question-row').count(),0);assert.equal(await page.locator('#answer-detail').innerText(),'');
 for(const width of [390,320]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
 assert.equal(await page.evaluate(()=>localStorage.getItem('motionnote.study.v1')),before);
 await page.goto(base+'/');await page.waitForSelector('[data-action=start]');await page.locator('#cloud-account').click();await page.waitForSelector('#account-form');assert.ok((await page.locator('#account-dialog').innerText()).includes('회원가입'));
 assert.deepEqual(errors,[]);console.log('PASS: live guest menu and direct-URL denial, mobile access notice, login/signup dialog, no learning-state writes');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
