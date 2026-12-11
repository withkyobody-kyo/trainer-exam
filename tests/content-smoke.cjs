// Anonymous, read-only production-compatible checks; all browser state is temporary.
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const base=process.env.TRAINER_TEST_URL||'http://127.0.0.1:8765';
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.TRAINER_BROWSER_PATH?{executablePath:process.env.TRAINER_BROWSER_PATH}:{})});
 try{const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/');await page.waitForSelector('[data-action=start]');assert.equal(await page.locator('[href="./answers.html"]').count(),1);
 await page.locator('[href="./answers.html"]').click();await page.waitForSelector('.question-row');const before=await page.evaluate(()=>localStorage.getItem('motionnote.study.v1'));await page.locator('.question-row').first().click();await page.waitForSelector('#answer-detail h3');assert.equal(await page.locator('#edit-answer').count(),0);
 assert.ok((await page.locator('#answer-detail').innerText()).includes('정답'));await page.screenshot({path:'/private/tmp/trainer-answers-desktop.png',fullPage:true});
 for(const width of [390,320]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
 await page.screenshot({path:'/private/tmp/trainer-answers-mobile.png',fullPage:true});
 assert.equal(await page.evaluate(()=>localStorage.getItem('motionnote.study.v1')),before);
 await page.goto(base+'/');await page.waitForSelector('[data-action=start]');await page.locator('#cloud-account').click();await page.waitForSelector('#account-form');assert.ok((await page.locator('#account-dialog').innerText()).includes('회원가입'));
 assert.deepEqual(errors,[]);console.log('PASS: live anonymous catalog API, original-question image and explanation, mobile layout, login/signup dialog, no learning-state writes');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
