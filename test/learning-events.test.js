'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {createLearningEvent,eventId} = require('../packages/learning/events.cjs');

test('shared learning event contract normalizes optional fields and keeps measured time',()=>{
  assert.deepEqual(createLearningEvent({event_id:'e1',concept_id:'word:cut_down',source:'game',scenario:'travel',ability:'production',success:true,response_time_ms:820}),{
    event_id:'e1',concept_id:'word:cut_down',source:'game',scenario:'travel',ability:'production',success:true,response_time_ms:820
  });
  assert.equal(eventId('practice','run',3),'practice:run:3');
});

test('shared learning event contract rejects ambiguous or unsafe records',()=>{
  assert.throws(()=>createLearningEvent({event_id:'e1',concept_id:'x',source:'unknown',ability:'recognition',success:true}),/unknown source/);
  assert.throws(()=>createLearningEvent({event_id:'e1',concept_id:'x',source:'reading',ability:'recognition',success:1}),/success/);
  assert.throws(()=>createLearningEvent({event_id:'e1',concept_id:'x',source:'reading',ability:'recognition',success:true,response_time_ms:-1}),/response time/);
});
