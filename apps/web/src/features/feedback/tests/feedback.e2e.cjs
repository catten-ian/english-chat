'use strict';
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {startServer,login} = require('../../../../../../test/helpers');

async function check(page, url, token, mobile) {
  page.setDefaultTimeout(9500);
  const errors = [];
  page.on('pageerror', e => { console.error(e); errors.push(e.message); });
  await page.addInitScript(t => {
    localStorage.setItem('ai_en_token', t);
    localStorage.setItem('ai_en_user', 'test');
  },token);
  // The local fixture serves the release snapshot at / without the channel proxy.
  await page.route(url+'/english-dev/**',route=>route.continue({url:route.request().url().replace(url+'/english-dev/',url+'/')}));
  await page.goto(url);
  await page.click('#homePage [data-mode=chat]:visible');
  if (!await page.isVisible('[data-action=open-settings]:visible')) await page.click('.mobile-more-btn');
  await page.click('[data-action=open-settings]:visible');
  await page.locator('[data-action=open-feedback]').first().evaluate(el=>{
    for(let p=el.parentElement;p;p=p.parentElement) if(p.tagName==='DETAILS') p.open=true;
  });
  await page.click('[data-action=open-feedback]:visible');
  const message='Feedback '+mobile;
  await page.fill('#feedbackBody',message);
  await page.selectOption('#feedbackType','bug');
  const button=page.locator('[data-action=submit-feedback]');
  let attempts=0;
  await page.route('**/api/feedback',route=>{
    if(route.request().method()==='POST' && ++attempts===1) return route.abort();
    return route.fallback();
  });
  await button.click();
  await page.waitForFunction(()=>!document.querySelector('[data-action=submit-feedback]').disabled);
  assert.equal(attempts,1);
  assert.equal(await page.inputValue('#feedbackBody'),message);
  const sent=page.waitForResponse(r=>r.url().endsWith('/api/feedback') && r.request().method()==='POST');
  await button.evaluate(el=>{el.click(); el.click();});
  assert.equal((await sent).status(),201);
  await page.locator('#feedbackHistory').filter({hasText:message}).waitFor();
  assert.equal(await page.inputValue('#feedbackBody'),'');
  assert.equal(attempts,2);
  assert.deepEqual(errors,[]);
  console.log('Feedback retry and history passed',page.viewportSize());
}

(async()=>{
  const server=await startServer({});
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    for(const mobile of [false,true]){
      const token=await login(server.port,'test','test');
      const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800}});
      await check(page,'http://127.0.0.1:'+server.port,token,mobile);
      await page.close();
    }
  } finally {await browser?.close(); await server.stop();server.cleanup();}
})().catch(e=>{console.error(e);process.exitCode=1;});
