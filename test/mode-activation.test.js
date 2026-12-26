'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

test('module navigation paints immediately and drops a stale activation after rapid switching',()=>{
  const jobs=[];
  const area=()=>({style:{display:'none'},attrs:{},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]}});
  const elements={
    homePage:area(),sidePanel:area(),chatArea:area(),readingArea:area(),translateArea:area(),
    newConvBtn:area(),difficultyCtl:area(),
  };
  elements.homePage.style.display='flex';
  elements.mainArea={querySelectorAll:()=>[elements.chatArea,elements.readingArea,elements.translateArea]};
  const sandbox={
    currentMode:'chat', currentPracticeTab:'review',currentGameTab:'charade',
    readLocalCache:()=>null, writeLocalCache(){}, requestAnimationFrame:fn=>jobs.push(fn),
    document:{body:{classList:{remove(){}}},getElementById:id=>elements[id],
      querySelectorAll:()=>[],},
    AudioManager:{stopSpeech(){}},closeDrawers(){},closeMobileMore(){},resetAnalysisForMode(){},
    translationCount:0,initTranslationPractice(){},renderTranslateHistory(){},renderTranslationFeedbackPager(){},
    readingCount:0,ensureReadingLoaded(){}
  };
  sandbox.initTranslationPractice=()=>sandbox.translationCount++;
  sandbox.ensureReadingLoaded=()=>sandbox.readingCount++;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync('js/app/15-modes.js','utf8'),sandbox);
  sandbox.switchMode('reading');
  assert.equal(elements.readingArea.style.display,'flex');
  assert.equal(sandbox.readingCount,0,'defer content work until after the selection paint');
  sandbox.switchMode('translation');
  while(jobs.length) jobs.shift()();
  assert.equal(sandbox.readingCount,0,'obsolete module initialization is skipped');
  assert.equal(sandbox.translationCount,1);
  assert.equal(elements.translateArea.attrs['aria-busy'],undefined);
  const perf=sandbox.__learningModePerf();
  assert.equal(perf.entries.length,2);
  assert.equal(perf.entries[0].mode,'reading');
  assert.equal(perf.entries[0].firstVisibleMs,null,'a stale activation that never painted is not reported as visible');
  assert.ok(Number.isFinite(perf.entries[1].firstVisibleMs));
  assert.ok(Number.isFinite(perf.entries[1].initializationMs));
  assert.ok(Number.isFinite(perf.entries[1].totalMs));
  assert.ok(perf.cancelledActivations >= 1);
});
