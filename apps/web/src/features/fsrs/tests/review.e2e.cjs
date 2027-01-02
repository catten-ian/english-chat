'use strict';
const { chromium } = require('playwright');
const { DatabaseSync } = require('node:sqlite');
const { createHash } = require('node:crypto');
const { resolve, join } = require('node:path');
const assert = require('node:assert/strict');
const root = resolve(__dirname,'../../../../../..');
const { startServer, login, makeTempDir } = require(join(root,'test/helpers'));
const { build } = require(join(root,'services/scheduler/server'));

async function checkReview() {
  const dir = makeTempDir('review-e2e');
  const app = await build({root:dir,secret:'fixture'});
  let server, browser;
  try {
    const host = await app.listen({host:'127.0.0.1',port:0});
    server = await startServer({dataDir:dir,env:{AI_EN_SCHEDULER_URL:host,AI_EN_SCHEDULER_SECRET:'fixture'}});
    const token = await login(server.port,'test','test');
    const url = 'http://127.0.0.1:' + server.port;
    const api = async (path, body) => {
      const res = await fetch(url+'/api/native-anki/'+path,{method:'POST',
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
      assert.equal(res.status,200);
      return (await res.json()).data;
    };
    await api('notes',{deck:'Grammar',fields:{Question:'If I <b>had known</b>, I <u>___</u> (call) you.',
      Answer:'<b>would have called</b>',Explanation:'<em>过去</em>的假设'}});
    const next = await api('notes',{deck:'Words',fields:{Question:'distinction',Answer:'区别'}});
    await api('cards/'+next.id+'/answer',{rating:4,event_id:'future',response_time_ms:7000});
    browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const page = await browser.newPage({viewport:{width:1280,height:800}});
    page.setDefaultTimeout(9500);
    const openHomeMode = mode => page.locator(
      '#modeNav [data-mode="' + mode + '"]:visible, #homePage [data-mode="' + mode + '"]:visible'
    ).first().click();
    const capture = async name => {
      if (process.env.QA_SCREENSHOTS) await page.screenshot({path:join(process.env.QA_SCREENSHOTS,name+'.png')});
    };
    page.on('console',msg=>{if (['error','warning'].includes(msg.type())) console.log(msg.type(),msg.text().slice(0,140))});
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('response',response=>{
      if(response.status()>=400) console.log(response.status(),new URL(response.url()).pathname);
    });
    await page.addInitScript(value=>{
      localStorage.setItem('ai_en_token',value);
      localStorage.setItem('ai_en_user','test');
      localStorage.setItem('ai_en_native_scheduler_mode','1');
    },token);
    await page.goto(url);
    console.log(page.url(),await page.title());
    assert.equal(await page.locator('vite-error-overlay').count(),0);
    await page.evaluate(()=>{
      window.lookupCalls=0;
      streamDict=async()=>{window.lookupCalls++;return JSON.stringify({type:'phrase',phrase:'cuts down',meaning:'削减'})};
      callAPI=async()=>JSON.stringify({senses:[{meaning:'减少'}]});
    });
    await openHomeMode('chat');
    await page.evaluate(() => {
      const bubble=document.createElement('div');
      bubble.className='ai-bubble';
      bubble.innerHTML='He cuts down waste, but the result is interesting.';
      document.querySelector('#messages').appendChild(bubble);
      const text=bubble.firstChild;
      const range=document.createRange();
      range.setStart(text,3); range.setEnd(text,12);
      const selection=getSelection(); selection.removeAllRanges(); selection.addRange(range);
      bubble.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
    });
    await page.locator('#translateTip.tip-visible').waitFor();
    assert.equal(await page.locator('#tipWord').innerText(),'cuts down');
    assert.equal(await page.locator('#tipMeaning').textContent(),'');
    assert.equal(await page.locator('#tipTranslate').innerText(),'划词翻译');
    assert.equal(await page.locator('#tipTranslate').isDisabled(),false);
    assert.equal(await page.evaluate(()=>window.lookupCalls),0);
    assert.equal(await page.locator('#tipLemma strong').innerText(),'cut down');
    await capture('vocab-selection');
    await page.click('#tipTranslate');
    await page.locator('#tipMeaning').filter({hasText:'削减'}).waitFor();
    assert.equal(await page.evaluate(()=>window.lookupCalls),1);
    await page.click('#tipAdd');
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('ai_en_vocab')).at(-1).word),'cut down');
    assert.equal(await page.evaluate(()=>getVocab().at(-1).translation),'削减');
    await page.evaluate(() => {
      const bubble=[...document.querySelectorAll('#messages .ai-bubble')].find(el=>el.innerText.includes('He cuts down waste'));
      setSetting('vocabAutoLemma',false);
      const text=bubble.firstChild, range=document.createRange();
      range.setStart(text,3); range.setEnd(text,12);
      const selection=getSelection(); selection.removeAllRanges(); selection.addRange(range);
      bubble.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
    });
    await page.click('#tipAdd');
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('ai_en_vocab')).at(-1).word),'cuts down');
    await page.click('[data-action=open-settings]:visible');
    await page.locator('#settingsModal summary').filter({hasText:'生词本'}).click();
    assert.equal(await page.locator('#setVocabAutoLemma').isChecked(),false);
    await page.locator('#setVocabAutoLemma').check();
    await capture('vocab-setting');
    await page.click('#settingsModal [data-action=save-settings]');
    assert.equal(await page.evaluate(()=>getSetting('vocabAutoLemma',false)),true);
    await page.evaluate(()=>addVocabManual(-1));
    await page.locator('#vocabEditWord').fill('looked after');
    await page.click('[data-action=vocab-add-sense]');
    await page.locator('#vocabSenseRows [data-sense-field=text]').first().fill('减少；削减');
    await page.click('[data-action=save-vocab-editor]');
    assert.equal(await page.evaluate(()=>getVocab().at(-1).word),'looked after');
    await page.evaluate(()=>addVocabManual(getVocab().length-1));
    await page.locator('#vocabEditWord').fill('looked up');
    await page.click('[data-action=save-vocab-editor]');
    assert.equal(await page.evaluate(()=>getVocab().at(-1).word),'looked up');
    await page.evaluate(()=>showHome());
    await openHomeMode('reading');
    await page.waitForFunction(()=>!document.querySelector('#readingArea').hasAttribute('aria-busy'));
    const modePerf = await page.evaluate(() => window.__learningModePerf());
    const readingPerf = modePerf.entries.findLast?.(entry => entry.mode === 'reading') || [...modePerf.entries].reverse().find(entry => entry.mode === 'reading');
    assert.ok(readingPerf && Number.isFinite(readingPerf.firstVisibleMs) && Number.isFinite(readingPerf.initializationMs));
    await page.evaluate(() => showHome());
    await openHomeMode('game');
    await page.waitForFunction(()=>!document.querySelector('#gameArea').hasAttribute('aria-busy'));
    const gamePerf = await page.evaluate(() => window.__learningModePerf());
    const gameEntry = [...gamePerf.entries].reverse().find(entry => entry.mode === 'game');
    assert.ok(gameEntry && Number.isFinite(gameEntry.firstVisibleMs) && Number.isFinite(gameEntry.totalMs));
    await page.evaluate(() => showHome());
    await openHomeMode('game');
    await page.waitForFunction(()=>!document.querySelector('#gameArea').hasAttribute('aria-busy'));
    const repeatPerf = await page.evaluate(() => window.__learningModePerf());
    const repeatedGame = [...repeatPerf.entries].reverse().find(entry => entry.mode === 'game');
    assert.ok(repeatedGame && Number.isFinite(repeatedGame.firstVisibleMs) && Number.isFinite(repeatedGame.totalMs));
    console.log('Module switch timing (ms):', JSON.stringify({
      readingCold: { firstFrame: readingPerf.firstVisibleMs, initialize: readingPerf.initializationMs, total: readingPerf.totalMs },
      gameCold: { firstFrame: gameEntry.firstVisibleMs, initialize: gameEntry.initializationMs, total: gameEntry.totalMs },
      gameRepeat: { firstFrame: repeatedGame.firstVisibleMs, initialize: repeatedGame.initializationMs, total: repeatedGame.totalMs }
    }));
    const modeRuns = [];
    for (const mode of ['chat','practice','writing','translation','game','chat']) {
      await page.evaluate(() => showHome());
      await openHomeMode(mode);
      const workspace = mode === 'translation' ? 'game' : mode;
      const areaId = workspace + 'Area';
      await page.locator('#' + areaId).waitFor({state:'visible'});
      await page.waitForFunction(id=>!document.getElementById(id)?.hasAttribute('aria-busy'),areaId);
      if (mode === 'translation') {
        assert.equal(await page.evaluate(() => isTranslationPracticeActive()), true);
        await page.locator('#translateArea').waitFor({state:'visible'});
      }
      const snapshot = await page.evaluate(() => window.__learningModePerf());
      const entry = [...snapshot.entries].reverse().find(row=>row.mode===workspace);
      assert.ok(entry && Number.isFinite(entry.firstVisibleMs) && Number.isFinite(entry.totalMs),mode+' navigation records timings');
      modeRuns.push({mode,firstFrame:entry.firstVisibleMs,initialize:entry.initializationMs,total:entry.totalMs});
    }
    console.log('Additional module timing (ms):',JSON.stringify(modeRuns));
    const examRuns = [];
    for (const visit of ['cold','repeat']) {
      const started = Date.now();
      await page.goto(url+'/speaking-exam.html?version=beta');
      await page.locator('.exam-paper-picker').waitFor();
      const elapsed = Date.now()-started;
      const paperCount = await page.locator('.exam-paper-picker option').count();
      assert.ok(paperCount>1,'full simulation paper chooser loads');
      examRuns.push({visit,readyMs:elapsed,papers:paperCount});
      if (visit==='cold') await capture('full-exam-cold');
      else await capture('full-exam-repeat');
    }
    console.log('Full simulation route timing (ms):',JSON.stringify(examRuns));
    await page.goto(url);
    await page.waitForFunction(()=>location.pathname==='/'&&document.title.includes('AI 英语对话教练'));
    await page.evaluate(()=>{
      window.lookupCalls=0;
      streamDict=async()=>{window.lookupCalls++;return JSON.stringify({type:'phrase',phrase:'cuts down',meaning:'削减'})};
      callAPI=async()=>JSON.stringify({senses:[{meaning:'减少'}]});
    });
    await page.evaluate(() => showHome());
    await openHomeMode('reading');
    await page.waitForFunction(()=>!document.querySelector('#readingArea').hasAttribute('aria-busy'));
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(()=>startReading({id:'demo',title:'A small change',lang:'en',paragraphs:['He cuts down waste. That is interesting.']}));
    const chooseReading = async word => {
      await page.locator('#rdContent p').first().evaluate((el,word)=>{
        const node=el.firstChild, start=node.textContent.indexOf(word);
        const range=document.createRange();
        range.setStart(node,start);range.setEnd(node,start+word.length);
        const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
        el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
      },word);
      await page.locator('#translateTip.tip-visible #tipWord').filter({hasText:word}).waitFor();
    };
    await chooseReading('cuts down');
    assert.ok(await page.locator('#tipNote').isVisible());
    await page.waitForFunction(()=>!document.querySelector('#toastStack .toast'));
    await capture('vocab-reading-mobile');
    await page.locator('#tipUseLemma').uncheck();
    assert.equal(await page.evaluate(()=>getSetting('vocabAutoLemma',false)),true);
    await page.click('#tipAdd');
    await chooseReading('interesting');
    assert.equal(await page.locator('#tipLemma').isVisible(),false);
    assert.equal(await page.evaluate(()=>window.lookupCalls),0);
    await page.click('#tipAdd');
    assert.equal(await page.evaluate(()=>getVocab().at(-1).word),'interesting');
    await page.evaluate(()=>{
      streamDict=()=>new Promise(resolve=>{window.finishLookup=()=>resolve(JSON.stringify({word:'study',meanings:['学习']}))});
    });
    await chooseReading('waste');
    await page.click('#tipTranslate');
    await chooseReading('interesting');
    await page.evaluate(()=>window.finishLookup());
    assert.equal(await page.locator('#tipMeaning').textContent(),'');
    await page.click('#translateTip .tip-close');
    await page.setViewportSize({width:1280,height:800});
    await page.evaluate(()=>showHome());
    await openHomeMode('practice');
    await page.click('#pmPaneReview [data-action=open-review-options]');
    const settings = page.locator('.schedule-options');
    await settings.getByRole('combobox',{name:'牌组',exact:true}).selectOption('Words');
    await settings.getByLabel('目标保留率（%）').fill('94');
    await settings.getByLabel('遗忘次数阈值').fill('1');
    await settings.getByLabel('达到阈值时').selectOption('suspend');
    await settings.getByLabel('周日').selectOption('minimum');
    await settings.getByRole('button',{name:'保存设置'}).click();
    await settings.getByRole('status').filter({hasText:'设置已保存'}).waitFor();
    const preset = await api('deck-options/get',{deck_name:'Words'});
    assert.equal(preset.options.retention,0.94);
    assert.equal(preset.options.easy_days[6],'minimum');
    await capture('fsrs-deck-options');
    page.once('dialog',d=>d.accept());
    await settings.getByRole('button',{name:'用复习历史优化'}).click();
    await settings.getByRole('status').filter({hasText:'历史不足'}).waitFor();
    assert.equal((await api('deck-options/get',{deck_name:'Words'})).revision,preset.revision);
    await settings.getByRole('button',{name:'返回',exact:true}).click();
    await page.locator('#review-browser .cb header').getByRole('button',{name:'返回',exact:true}).click();
    await page.click('#pmPaneReview [data-action=start-web-review]');
    assert.equal(await page.locator('.wr-cloze b').innerText(),'had known');
    await capture('fsrs-full');
    const field = page.locator('#ankiReviewModal input').first();
    await field.fill('would have called');
    await page.click('[data-mode=full] .wr-switch');
    const bar=await page.locator('.wr-bar').boundingBox();
    await page.mouse.move(bar.x+25,bar.y+20);
    await page.mouse.down();
    await page.mouse.move(bar.x-80,bar.y+60,{steps:5});
    await page.mouse.up();
    assert.ok((await page.locator('.wr-bar').boundingBox()).x<bar.x-80);
    await capture('fsrs-window');
    await page.click('[data-mode=window] .wr-switch');
    assert.equal(await field.inputValue(),'would have called');
    await field.press('Enter');
    assert.match(await page.locator('#wrResult').innerText(),/回答正确/);
    assert.equal(await page.locator('#wrResult em').innerText(),'过去');
    await page.click('[data-wr-grade="3"]');
    await page.getByText('复习完成!',{exact:true}).waitFor();
    const shard = Number(createHash('sha256').update('test').digest().readBigUInt64BE()%4n);
    const timingDb = new DatabaseSync(join(dir,'shard-'+String(shard).padStart(4,'0')+'.db'),{readOnly:true});
    try {
      const responseTime = timingDb.prepare('SELECT response_time_ms FROM revlog ORDER BY id DESC LIMIT 1').get()?.response_time_ms;
      assert.ok(Number.isInteger(responseTime)&&responseTime>0,'a browser review stores its measured response time');
      console.log('Measured browser response time:',responseTime,'ms');
    } finally { timingDb.close(); }
    await page.click('.wr-bar [data-action=browse-review-cards]');
    await page.fill('.cb input[type=search]','distinction');
    await page.click('.cb form button');
    await page.locator('.cb button[aria-pressed=true]').filter({hasText:'distinction'}).waitFor();
    await page.locator('.cb').getByRole('button',{name:'预览卡片',exact:true}).click();
    const cardPreview = page.locator('.cb .card-preview');
    assert.match(await cardPreview.innerText(),/distinction/);
    assert.doesNotMatch(await cardPreview.innerText(),/区别/);
    await cardPreview.getByRole('button',{name:'翻到背面'}).click();
    assert.match(await cardPreview.innerText(),/区别/);
    await page.locator('.cb').getByRole('button',{name:'返回编辑'}).click();
    const editor = page.locator('.cb .html-field').nth(1);
    await editor.locator('.code-mode').click();
    const html = '<b>区别</b>，<i>差别</i><br><span style="color: #2563eb">distinction</span> &amp; &lt;term&gt;';
    const original = html + '<img src="bad" onerror="alert(1)"><script>alert(1)</script>';
    await editor.locator('textarea').fill(original);
    assert.equal(await editor.locator('.source-panel b').innerText(),'区别');
    assert.equal(await editor.locator('.source-panel script,.source-panel img').count(),0);
    await editor.locator('textarea').press('Control+Shift+x');
    assert.equal(await editor.locator('script,img').count(),0);
    assert.equal(await editor.locator('b').innerText(),'区别');
    assert.equal(await editor.locator('.rich-content').getAttribute('contenteditable'),'false');
    await editor.locator('.code-mode').click();
    assert.equal(await editor.locator('textarea').inputValue(),original);
    await editor.locator('textarea').fill(html);
    await capture('fsrs-html');
    await editor.locator('.code-mode').click();
    const visual = editor.locator('.rich-content');
    await visual.click();
    await page.keyboard.press('Control+a');
    await editor.locator('button.underline').click();
    assert.ok((await visual.innerHTML()).includes('<u>'));
    await editor.locator('button.insertUnorderedList').click();
    assert.ok(await visual.locator('li').count());
    await editor.locator('.red-text').click();
    assert.match(await visual.innerHTML(),/b91c1c|185, 28, 28/i);
    await visual.evaluate(el=>{
      const data = new DataTransfer();
      data.setData('text/html','<b data-action="close-web-review">paste</b><img src="bad" onerror="alert(1)">');
      el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,cancelable:true,bubbles:true}));
    });
    assert.equal(await visual.locator('img,[data-action]').count(),0);
    assert.match(await visual.innerText(),/paste/);
    await editor.locator('.code-mode').click();
    await editor.locator('textarea').fill(html);
    await editor.locator('.code-mode').click();
    await page.click('.cb .editor .accent');
    await page.locator('.cb [role=status]').filter({hasText:'已保存'}).waitFor();
    const saved = (await api('cards/browse',{q:'distinction'})).cards[0];
    assert.equal(saved.fields.Answer,html);
    assert.match(await visual.innerText(),/distinction & <term>/);
    await editor.locator('.code-mode').click();
    await editor.locator('textarea').fill(html+' draft');
    assert.equal(await page.locator('.cb [role=status]').innerText(),'未保存');
    await api('cards/update',{card_id:saved.id,expected_version:saved.version,fields:saved.fields,tags:['changed']});
    await editor.locator('textarea').press('Control+s');
    await page.locator('.cb [role=status]').filter({hasText:'草稿已保留'}).waitFor();
    assert.equal(await editor.locator('textarea').inputValue(),html+' draft');
    page.once('dialog',d=>d.accept());
    await page.locator('.cb header').getByRole('button',{name:'返回',exact:true}).click();
    await page.click('.wr-bar [data-action=close-web-review]');
    await page.click('[data-review-mode=window]:visible');
    await page.locator('.wr-shell[data-mode=window]').waitFor();
    await page.setViewportSize({width:390,height:844});
    await page.click('.wr-bar [data-action=browse-review-cards]');
    await page.locator('.cb button.row').filter({hasText:'distinction'}).click();
    await page.locator('.cb .editor .rich-content').first().waitFor();
    assert.equal(await editor.locator('i').innerText(),'差别');
    await editor.locator('.code-mode').click();
    assert.equal(await editor.locator('textarea').inputValue(),html);
    assert.ok(await page.locator('.cb').evaluate(el=>el.scrollWidth<=el.clientWidth));
    await capture('fsrs-mobile');
    const beforeLapse = (await api('cards/browse',{q:'distinction'})).cards[0];
    const lapse = await api('cards/'+beforeLapse.id+'/answer',{
      rating:1, event_id:'test-leech', now:beforeLapse.due_at, expected_version:beforeLapse.version
    });
    assert.equal(lapse.review.leeched,true);
    await page.locator('.cb').getByRole('button',{name:'返回列表',exact:true}).click();
    await page.locator('.cb').getByRole('button',{name:'难卡',exact:true}).click();
    await page.locator('.cb button.row').filter({hasText:'已暂停'}).click();
    await page.locator('.cb').getByRole('button',{name:'恢复复习',exact:true}).click();
    await page.locator('.cb').getByRole('status').filter({hasText:'已恢复复习'}).waitFor();
    assert.equal((await api('cards/browse',{q:'distinction'})).cards[0].suspended,false);
    await page.locator('.cb header').getByRole('button',{name:'排程设置',exact:true}).click();
    assert.equal(await settings.getByLabel('目标保留率（%）').inputValue(),'94');
    assert.ok(await settings.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await capture('fsrs-deck-options-mobile');
    if (process.env.CHECK_WORLD_GAME) {
      await page.setViewportSize({width:1280,height:800});
      await page.goto(url+'/world-game/?view=2d');
      await page.click('#wg-translate-toggle');
      const requests=[];
      page.on('request',request=>{if(request.url().includes('/proxy/chat'))requests.push(request.url())});
      await page.evaluate(()=>{
        const line=document.createElement('p');
        line.textContent='takes off';
        document.querySelector('.wg-shell').append(line);
        const range=document.createRange();
        range.selectNodeContents(line);
        const selection=getSelection(); selection.removeAllRanges(); selection.addRange(range);
      });
      await page.locator('#wg-translate-run').waitFor();
      assert.equal(requests.length,0);
      await page.click('#wg-vocab-add');
      await page.locator('#wg-vocab-status').filter({hasText:'take off'}).waitFor();
      await capture('vocab-world');
    }
    {
      const deck = await page.evaluate(()=>ankiVocabDeck());
      const original = await api('notes',{deck,fields:{Front:'银行 / 河岸\n\n答案形式：1 个单词',Back:'bank'}});
      await page.evaluate(async()=>{
        await saveVocab([{word:'bank',senses:[{text:'银行'},{text:'河岸',focus:true}]}]);
        await pushAllToAnki();
      });
      const readCard = async()=> (await api('cards/all',{deck_name:deck})).find(c=>c.id===original.id);
      const updated = await readCard();
      assert.match(updated.fields.Front,/河岸/);
      assert.doesNotMatch(updated.fields.Front,/银行/);
      assert.match(updated.fields.Back,/银行.*★ 河岸/);
      assert.equal(updated.due_at,original.due_at);
      assert.equal(updated.version,original.version+1);
      await page.evaluate(()=>pushAllToAnki());
      assert.equal((await readCard()).version,updated.version);
    }
    assert.deepEqual(errors,[]);
    console.log('FSRS browser workflow passed');
  } finally {
    await browser?.close();
    await server?.stop();
    await app.close();
    server?.cleanup();
  }
}
checkReview().catch(error=>{console.error(error);process.exitCode=1;});
