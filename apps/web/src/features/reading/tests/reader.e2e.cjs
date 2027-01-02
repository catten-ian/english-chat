'use strict';
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {startServer,login} = require('../../../../../../test/helpers');

async function check(page, url, token, mobile) {
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => { console.error(e); errors.push(e.message); });
  await page.addInitScript(t => {
    localStorage.setItem('ai_en_token', t);
    localStorage.setItem('ai_en_user', 'test');
  },token);
  await page.goto(url);
  await page.click('#modeNav [data-mode=reading]:visible, #homePage [data-mode=reading]:visible');
  await page.waitForFunction(()=>!!document.getElementById('rdFile').onchange);
  if (await page.isVisible('#rdContent')) await page.click('[data-action=open-reading-picker]');
  await page.click('#rdSourceTabs [data-src=paste]');
  await page.setInputFiles('#rdFile',{name:'article.md',mimeType:'text/markdown',
    buffer:Buffer.from('# Reading\n\nThey **went** home.\n\nNext paragraph.')});
  await page.waitForFunction(()=>document.querySelector('#rdPasteTitle').value === 'Reading');
  await page.click('[data-action=start-reading-paste]');
  await page.waitForSelector('#rdContent p');
  assert.equal(await page.locator('#rdContent p').first().innerText(),'They went home.');
  const id = await page.evaluate(()=>{
    readingState.highlights.push({text:'went',note:'go',pIdx:0,startOffset:5,endOffset:9,color:'hl-yellow',id:'example'});
    return readingState.article.id;
  });
  await page.click('#rdEdit');
  await page.fill('#rdPasteText','First.\n\nThey went home.');
  await page.click('[data-action=start-reading-paste]');
  await page.waitForSelector('#rdContent');
  assert.deepEqual(await page.evaluate(()=>[readingState.article.id,readingState.highlights[0].pIdx,
    readingState.history.filter(h=>h.id===readingState.article.id).length]),[id,1,1]);
  await page.locator('#rdOpacity').fill('65');
  await page.locator('#rdOpacity').dispatchEvent('change');
  assert.equal(await page.evaluate(()=>getSetting('readingOpacity')),65);
  await page.evaluate(()=>{
    window.calls=0;
    document.addEventListener('beta-desk-lookup',e=>{window.deskCard=e.detail.card;});
    streamDict=async()=>{window.calls++; return JSON.stringify({word:'went',lemma:'go',phonetic:'/ɡəʊ/',
      senses:[{meaning:'去',pos:'v.'},{meaning:'变得',pos:'v.',example:'It went bad.',exampleZh:'它坏了。'}]});};
    callAPI=async()=>{window.calls++; throw Error('unexpected generation');};
    showSelectionActions(document.querySelector('#rdContent p').getBoundingClientRect(),'went','','They went home.',true);
  });
  await page.click('#tipTranslate');
  await page.uncheck('[data-tip-sense="0"]');
  await page.check('[data-tip-sense="1"]');
  await page.click('#tipAdd');
  assert.deepEqual(await page.evaluate(()=>{
    const v=getVocab().find(v=>v.word==='go');
    const q=webReviewVocabQuiz('go','去','');
    return [window.calls,v.senses[1].exampleZh,vocabPromptMeaning(v),q.meaning,q.fullMeaning,v.needsMeaningStandardization];
  }),[1,'它坏了。','变得','变得','去；★ 变得',false]);
  assert.deepEqual(await page.evaluate(async()=>{
    const ids=getVocab().find(v=>v.word==='go').senses.map(s=>s.id);
    showSelectionActions(document.querySelector('#rdContent p').getBoundingClientRect(),'went','','They went home.',true);
    await translateTipSelection();
    document.querySelector('[data-tip-sense="0"]').click();
    document.querySelector('[data-tip-sense="1"]').click();
    hideTip();
    saveSelectionEntry(window.deskCard);
    const v=getVocab().find(v=>v.word==='go');
    const fields={Front:vocabFrontText(vocabPromptMeaning(v),'go'),Back:vocabCompleteBack('go',v)};
    const quiz=webReviewQuizType({modelName:'英语学习-词汇',fields});
    return [window.calls,v.senses.every((s,i)=>s.id===ids[i]),quiz.word,quiz.meaning,quiz.fullMeaning];
  }),[1,true,'go','变得','去；★ 变得']);
  await page.evaluate(()=>{
    streamDict=async()=>JSON.stringify({type:'phrase',lemma:'take things for granted',senses:[{meaning:'视为理所当然'}]});
    showSelectionActions(document.querySelector('#rdContent p').getBoundingClientRect(),'took so many things for granted');
  });
  await page.click('#tipTranslate');
  await page.locator('#tipMeaning').filter({hasText:'视为理所当然'}).waitFor();
  await page.click('#tipAdd');
  assert.equal(await page.evaluate(()=>getVocab().at(-1).word),'take things for granted');
  const direct = await page.evaluate(async()=>{
    const original = {ensureQuizModelAndDeck,ankiAddNotesBatch,ankiAutoAdd,enqueueAnkiTask};
    let fields;
    try {
      ensureQuizModelAndDeck=async()=>{};
      ankiAddNotesBatch=async notes=>{fields=notes[0].fields;return {added:1};};
      await quickAddToAnki('go','去');
      ankiAutoAdd=true;
      let queued;
      enqueueAnkiTask=(_,payload)=>{queued=payload.notes[0].fields;};
      await processAnalysisForAnki({new_words:[{word:'go',meaning:'去'}]},'');
      return [fields,queued];
    } finally {
      ankiAutoAdd=original.ankiAutoAdd;
      enqueueAnkiTask=original.enqueueAnkiTask;
      ensureQuizModelAndDeck=original.ensureQuizModelAndDeck;
      ankiAddNotesBatch=original.ankiAddNotesBatch;
    }
  });
  for (const fields of direct) {
    assert.doesNotMatch(fields.Front,/去/);
    assert.match(fields.Front,/变得/);
    assert.match(fields.Back,/去.*变得/);
  }
  async function menu(action) {
    if (!await page.isVisible('[data-action='+action+']:visible')) await page.click('.mobile-more-btn');
    await page.click('[data-action='+action+']:visible');
  }
  await menu('open-feedback');
  const message = 'Reading feedback ' + mobile;
  await page.fill('#feedbackBody',message);
  await page.route('**/api/feedback',route=>route.request().method()==='POST'?route.abort():route.continue(),{times:1});
  await page.click('[data-action=submit-feedback]');
  await page.waitForSelector('[data-action=submit-feedback]:enabled');
  assert.equal(await page.inputValue('#feedbackBody'),message);
  await page.click('[data-action=submit-feedback]');
  await page.locator('#feedbackHistory').filter({hasText:message}).waitFor();
  await page.click('.modal-close:visible');
  await menu('open-settings');
  const expand = async selector=>page.locator(selector).evaluate(el=>{
    for(let p=el.parentElement;p;p=p.parentElement) if(p.tagName==='DETAILS') p.open=true;
  });
  await expand('#setEyeCare');
  await page.check('#setEyeCare');
  await expand('#setTtsVoice');
  const voice='JBFqnCBsd6RMkjVDRZzb';
  await page.selectOption('#setTtsVoice',voice);
  await page.route('**/api/proxy/tts/*',route=>route.fulfill({contentType:'audio/mpeg',body:'fixture'}));
  await page.evaluate(()=>{AudioManager.speakBlob=()=>{window.previewed=true;};});
  const request=page.waitForRequest('**/api/proxy/tts/'+voice);
  await page.click('[data-action=preview-tts]');
  await request;
  await page.waitForFunction(()=>window.previewed);
  assert.equal(await page.locator('[data-action=export-debug]').count(),1);
  await page.click('[data-action=save-settings]');
  await page.waitForFunction(()=>document.documentElement.classList.contains('eye-care'));
  assert.equal(await page.evaluate(()=>defaultTtsVoice()),voice);
  assert.deepEqual(errors,[]);
  console.log('Reader workflow passed',page.viewportSize());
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
