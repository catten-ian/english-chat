'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {createLemmatizer} = require('../packages/learning/lemma.mjs');
const {lexicon} = require('../packages/learning/lexicon.mjs');
const lemma = createLemmatizer(lexicon);

test('conservatively restores verb forms without confusing adjective -ing endings',()=>{
  assert.equal(lemma('cuts down'),'cut down');
  assert.equal(lemma('Cuts down'),'Cut down');
  assert.equal(lemma('looked after'),'look after');
  assert.equal(lemma('went out'),'go out');
  assert.equal(lemma('studies','She studies every evening.'),'study');
  assert.equal(lemma('uses','He uses a dictionary.'),'use');
  assert.equal(lemma('interesting','This is an interesting story.'),'interesting');
  assert.equal(lemma('cuts down','',false),'cuts down');
  assert.equal(lemma('cuts','The cuts were expensive.'),'cuts');
  assert.equal(lemma('cutting down'),'cut down');
  assert.equal(lemma('cuts down on'),'cut down on');
  assert.equal(lemma('took off'),'take off');
  assert.equal(lemma('looks forward to'),'look forward to');
  assert.equal(lemma('dealt with'),'deal with');
  assert.equal(lemma('uses'),'use');
  assert.equal(lemma('used','She used a map.'),'use');
  assert.equal(lemma('stopped','We stopped there.'),'stop');
  assert.equal(lemma('running','I was running late.'),'run');
  assert.equal(lemma('running','running shoes'),'running');
  assert.equal(lemma('went'),'go');
  assert.equal(lemma('children'),'child');
  assert.equal(lemma('books'),'book');
  assert.equal(lemma('studies'),'study');
  assert.equal(lemma('has'),'have');
  assert.equal(lemma('been'),'be');
  assert.equal(lemma('tried'),'try');
  assert.equal(lemma('watched'),'watch');
  assert.equal(lemma('books','The books are good.'),'book');
  assert.equal(lemma('used','a used car'),'used');
  assert.equal(lemma('as'),'as');
  for (const w of ['interesting','boring','amazing','interested','excited','news','physics','series','glasses','business','NASA','class','success','He cuts down','cutting edge']) {
    assert.equal(lemma(w),w);
  }
});
