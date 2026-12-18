'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {titleOf,states,dueDate}=require('../services/labels.js');
test('FSRS labels map shared scheduler states and sanitize card titles',()=>{
 assert.equal(titleOf({fields:{Question:'<b>Question</b>'}}),'Question');
 assert.equal(states.relearning,'重新学习');
 assert.equal(dueDate({state_name:'new'}),'未学习');
});
