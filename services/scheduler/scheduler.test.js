'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createServer}=require('node:http');
const {cardsFor}=require('./cards');
const {insights}=require('./insights');
test('owner-scoped FSRS database preserves schedule and history through edit, pages all cards, and records measured reviews idempotently',async()=>{

 let db;
 try {
  db=new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));
  const now='2026-12-16T10:00:00Z';
  db.prepare('INSERT INTO decks VALUES (?,?,?,?,?)').run('d1','alice','My deck',now,now);
  db.prepare('INSERT INTO decks VALUES (?,?,?,?,?)').run('d2','bob','My deck',now,now);
  db.prepare('INSERT INTO notes VALUES (?,?,?,?,?,?,?,?)').run('n1','alice','d1','Basic',JSON.stringify({Question:'one',Answer:'one'}),JSON.stringify(['concept:x','scenario:travel']),now,now);
  db.prepare('INSERT INTO notes VALUES (?,?,?,?,?,?,?,?)').run('n2','alice','d1','Basic',JSON.stringify({Question:'two',Answer:'two'}),JSON.stringify(['concept:x','scenario:news']),now,now);
  db.prepare('INSERT INTO notes VALUES (?,?,?,?,?,?,?,?)').run('n3','bob','d2','Basic',JSON.stringify({Question:'secret',Answer:'secret'}),'[]',now,now);
  db.prepare('INSERT INTO cards(id,user_id,note_id,deck_id,state,due_at,stability_fast,stability,difficulty,scheduled_days,reps,lapses,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
   .run('c1','alice','n1','d1',2,'2027-01-01T00:00:00Z',9,9,5,30,7,2,4,now,now);
  db.prepare('INSERT INTO cards(id,user_id,note_id,deck_id,state,due_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
   .run('c2','alice','n2','d1',0,now,now,now);
  db.prepare("INSERT INTO revlog(user_id,card_id,event_id,rating,state_before,state_after,scheduled_days,elapsed_days,reviewed_at,old_version,new_version,response_time_ms) VALUES('alice','c1','old',3,2,2,30,30,?,3,4,5000)").run(now);
  const c=cardsFor(db,'alice');
  const page=c.browse({limit:1});
  assert.equal(page.total,2); assert.equal(page.cards.length,1);
  assert.equal(c.counts(false).total,2);
  assert.equal(c.counts(true,'another deck').total,0);
  const before=c.get('c1');
  db.prepare(`INSERT INTO cards(id,user_id,note_id,deck_id,ordinal,due_at,created_at,updated_at)
    VALUES('sibling','alice','n1','d1',1,?,?,?)`).run(now,now,now);
  c.edit({card_id:'c1',expected_version:4,fields:{Question:'revised',Answer:'one'},tags:before.tags});
  const sibling=c.get('sibling');
  assert.equal(sibling.fields.Question,'revised');
  assert.equal(sibling.version,1);
  assert.equal(sibling.reps,0);
  assert.equal(sibling.due_at,now);
  assert.equal(c.get('c1').due_at,before.due_at);
  assert.equal(c.get('c1').reps,7);
  assert.throws(()=>c.get('n3'),{statusCode:404});
  assert.equal(db.prepare("SELECT count(*) n FROM revlog WHERE user_id='alice'").get().n,1);
  assert.throws(()=>c.edit({card_id:'c1',expected_version:4,fields:{Question:'stale',Answer:'one'}}),{statusCode:409});
  const first=await c.answer('c2',{rating:3,event_id:'evt-1',response_time_ms:7100});
  const retry=await c.answer('c2',{rating:3,event_id:'evt-1',response_time_ms:7100});
  assert.deepEqual(first,retry);
  assert.equal(db.prepare("SELECT response_time_ms FROM revlog WHERE event_id='evt-1'").get().response_time_ms,7100);
  assert.equal(Object.keys((await c.preview('c2')).options).length,4);
  const signal={event_id:'translation-1',concept_id:'x',source:'translation',ability:'production',success:false};
  const report=insights(db,'alice');
  assert.equal(report.record(signal).recorded,true);
  assert.equal(report.record(signal).recorded,false);
  assert.throws(()=>report.record({...signal,success:true}),{statusCode:409});
  const batch = {events:[{...signal,event_id:'game-1',concept_id:'word:cut_down',source:'game',ability:'recognition'},signal]};
  assert.throws(()=>report.record({events:[batch.events[0],null]}),{statusCode:400});
  assert.equal(report.mastery().length,1);
  assert.equal(report.mastery()[0].abilities.production.attempts,1);
  assert.equal(insights(db,'bob').mastery().length,0);
  const impact=insights(db,'alice').mastery();
  assert.equal(impact.find(x=>x.concept_id==='x').scenario_count,2);
  assert.equal(impact.find(x=>x.concept_id==='x').successful_scenarios,2);
  assert.equal(impact[0].average_response_ms,6050);
  c.edit({card_id:'c2',expected_version:first.card.version,fields:first.card.fields,tags:['concept:y','scenario:travel']});
  assert.deepEqual(report.mastery(),impact);
  const scoped=insights(db,'alice','My deck');
  assert.equal(scoped.mastery()[0].successful_scenarios,2);
  assert.equal(scoped.pace().response_time_sample_count,2);
  assert.equal(insights(db,'alice','other').pace().response_time_sample_count,0);
  assert.equal(insights(db,'alice').pace().response_time_sample_count,2);
  assert.equal(report.record(batch).recorded_count,1);
  assert.equal(report.record(batch).recorded_count,0);
  const word=report.mastery().find(row=>row.concept_id==='word:cut_down');
  assert.equal(word.abilities.recognition.attempts,1);
  assert.equal(word.average_response_ms,null);
  const entry={deck:'words',model:'英语学习-词汇',fields:{Front:'减少',Back:'cut down'},tags:['vocabulary','concept:word:cut_down']};
  const original=c.create(entry);
  const rated=await c.answer(original.id,{event_id:'vocab-grade',rating:3});
  const duplicate=c.create(entry);
  assert.equal(duplicate.duplicate,true);
  assert.equal(duplicate.id,original.id);
  assert.equal(duplicate.due_at,rated.card.due_at);
  assert.equal(duplicate.reps,1);
  assert.equal(c.counts(false,'words').total,1);
  assert.equal(db.prepare("SELECT count(*) n FROM revlog WHERE user_id='bob'").get().n,0);
 } finally { db?.close(); }
});

test('deck policy changes actual intervals, caps the due queue, and lets leeches resume without rescheduling', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));
  const cards = cardsFor(db,'alice');
  const now = '2030-01-01T08:00:00Z';
  const no = () => cards.create({deck:'Deck',fields:{Front:'Word',Back:'Meaning'}});
  const card = no(), other = no();
  const bob = cardsFor(db,'bob');
  bob.create({deck:'Deck',fields:{Front:'Other user'}});
  const initial = cards.readOptions('Deck');
  const original = await cards.preview(card.id,now);
  const { FSRS7_DEFAULT_WEIGHTS } = require('@english/fsrs');
  const weights = [...FSRS7_DEFAULT_WEIGHTS];
  weights[3] *= 1.1;
  const tuned = cards.updateOptions({deck_name:'Deck',expected_revision:0,options:{...initial.options,weights}});
  assert.equal(tuned.parameter_source,'custom');
  const changed = await cards.preview(card.id,now);
  assert.notEqual(changed.options.easy.card.stability,original.options.easy.card.stability);
  assert.equal(bob.readOptions('Deck').parameter_source,'default');
  assert.throws(() => cards.updateOptions({deck_name:'Deck',expected_revision:0,options:initial.options}),{statusCode:409});
  const settings = cards.updateOptions({deck_name:'Deck',expected_revision:1,options:{
    ...tuned.options,retention:0.95,maximum_interval:20,learning_steps:['3m','15m'],
    new_per_day:1,leech_threshold:1,leech_action:'suspend'
  }});
  const pending = await cards.preview(card.id,now);
  assert.equal(Date.parse(pending.options.again.due_at)-Date.parse(now),180000);
  assert.equal(cards.counts(true,'Deck',now).counts.new,1);
  assert.equal(insights(db,'alice','Deck').pace(20,now).new_card_count,1);
  await assert.rejects(cards.answer(card.id,{rating:4,event_id:'stale',now,schedule_revision:0}),{statusCode:409});
  const approved = await cards.answer(card.id,{rating:4,event_id:'initial',now,schedule_revision:settings.revision});
  assert.equal(approved.card.due_at,pending.options.easy.due_at);
  assert.equal(approved.card.stability,pending.options.easy.card.stability);
  assert.equal(cards.counts(true,'Deck',now).counts.new,0);
  assert.equal(insights(db,'alice','Deck').pace(20,now).new_card_count,0);
  assert.equal(cards.counts(true,'Deck','2030-01-02T08:00:00Z').counts.new,1);
  const failedAt = approved.card.due_at;
  const failed = await cards.answer(card.id,{rating:'again',event_id:'first-lapse',now:failedAt});
  assert.ok(failed.review.leeched);
  assert.ok(failed.card.suspended);
  assert.deepEqual(failed.card.tags,['leech']);
  assert.equal(cards.browse({state:'suspended',tag:'leech'}).cards[0].id,card.id);
  assert.equal(cards.browse({now:'2035-01-02T08:00:00Z'},true).cards.some(item=>item.id === card.id),false);
  assert.equal(cards.counts(true,'Deck','2035-01-02T08:00:00Z').total,1);
  await assert.rejects(cards.answer(card.id,{rating:3,event_id:'while-suspended',now:failedAt}),{statusCode:409});
  const resumed = cards.suspend({card_id:card.id,expected_version:failed.card.version,suspended:false});
  assert.equal(resumed.due_at,failed.card.due_at);
  assert.equal(resumed.lapses,failed.card.lapses);
  assert.deepEqual(cards.browse({now:'2035-01-02T08:00:00Z'},true).cards.map(c=>c.id).sort(),[other.id,card.id].sort());
  await assert.rejects(cards.optimize({deck_name:'Deck',expected_revision:settings.revision}),{statusCode:422});
  assert.equal(cards.readOptions('Deck').parameter_source,'custom');
});

test('easy days move an upcoming interval within fuzz bounds with preview and answer in agreement', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));
  const cards = cardsFor(db,'alice');
  const card = cards.create({deck:'Deck',fields:{Front:'Word'}});
  const now = '2030-03-04T08:00:00Z';
  db.prepare("UPDATE cards SET state=2,stability_fast=55,stability=55,difficulty=5,last_review_at=?,reps=5 WHERE id=?")
    .run('2030-02-04T08:00:00Z',card.id);
  const before = await cards.preview(card.id,now);
  const weekday = new Intl.DateTimeFormat('en-US',{weekday:'short',timeZone:'Asia/Shanghai'});
  const key = weekday.format(new Date(before.options.good.due_at));
  const days = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day => day === key ? 'minimum' : 'normal');
  const saved = cards.updateOptions({deck_name:'Deck',expected_revision:0,options:{easy_days:days}});
  const preview = await cards.preview(card.id,now);
  assert.notEqual(weekday.format(new Date(preview.options.good.due_at)),key);
  const result = await cards.answer(card.id,{rating:3,event_id:'easy-day',now,schedule_revision:saved.revision});
  assert.equal(result.card.due_at,preview.options.good.due_at);
  assert.equal(result.review.scheduled_days,preview.options.good.scheduled_days);
});

test('official FSRS-7 optimizer fits and persists non-default weights from an isolated deck history', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));
  const cards = cardsFor(db,'alice');
  const insert = db.prepare(`INSERT INTO revlog(user_id,card_id,event_id,rating,state_before,state_after,
    scheduled_days,elapsed_days,reviewed_at,old_version,new_version)
    VALUES('alice',?,?,?,?,2,1,1,?,?,?)`);
  for (let i=0;i<24;i++) {
    const card = cards.create({deck:'History',fields:{Front:'Word ' + i}});
    for (let j=0;j<8;j++) {
      const date = new Date(Date.UTC(2025,0,1+j*j+i)).toISOString();
      insert.run(card.id,`${i}:${j}`,j === 0 ? 3 : (i+j)%4 === 0 ? 1 : 3,j === 0 ? 0 : 2,date,j,j+1);
    }
  }
  const testCard = cards.create({deck:'History',fields:{Front:'Unseen'}});
  const now = '2030-03-04T08:00:00Z';
  const original = await cards.preview(testCard.id,now);
  const fitted = await cards.optimize({deck_name:'History',expected_revision:0});
  assert.equal(fitted.parameter_source,'optimized');
  assert.equal(fitted.training_samples,168);
  assert.notDeepEqual(fitted.options.weights,require('@english/fsrs').FSRS7_DEFAULT_WEIGHTS);
  assert.deepEqual(cards.readOptions('History'),fitted);
  const next = await cards.preview(testCard.id,now);
  assert.equal(next.parameter_source,'optimized');
  assert.notEqual(next.options.good.card.stability,original.options.good.card.stability);
  const review = await cards.answer(testCard.id,{rating:3,event_id:'fit-review',now,schedule_revision:fitted.revision});
  assert.equal(review.card.stability,next.options.good.card.stability);
});

test('four shard service reopens v2, paginates beyond 200 and separates authenticated users',async t=>{
  const {build}=require('./server');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'node-scheduler-'));
  const secret='test-only';
  let app=await build({root,secret});
  t.after(async()=>{
    await app.close();
    for(const name of fs.readdirSync(root)) {
      if(/^shard-000[0-3]\.db$/.test(name)) fs.unlinkSync(path.join(root,name));
    }
    fs.rmdirSync(root);
  });
  const call=(url,payload,user='test')=>app.inject({url:'/v1/'+url,method:'POST',payload,
    headers:{'x-scheduler-secret':secret,'x-scheduler-user':user}});
  assert.equal((await app.inject({method:'POST',url:'/v1/cards/browse',payload:{}})).statusCode,401);
  for(let i=0;i<205;i++) {
    const result=await call('notes',{deck:'demo',fields:{Front:'word '+i,Back:'含义'},tags:['demo']});
    assert.equal(result.statusCode,200);
  }
  await app.close();
  assert.equal(fs.readdirSync(root).filter(name=>name.endsWith('.db')).length,1,'unused shards stay uninitialized');
  await assert.rejects(build({root,secret,shards:8}),{message:'分片数量不匹配，停止启动'});
  app=await build({root,secret});
  const page=(await call('cards/browse',{offset:200,limit:40,tag:'demo'})).json().data;
  assert.equal(page.total,205);
  assert.equal(page.cards.length,5);
  assert.equal((await call('cards/browse',{user_id:'test'},'another')).json().data.total,0);
  const edit={card_id:page.cards[0].id,expected_version:0,fields:{Front:'edited',Back:'修订'}};
  assert.equal((await call('cards/update',edit,'another')).statusCode,404);
  assert.equal((await call('cards/update',edit)).statusCode,200);
  assert.equal((await call('cards/update',edit)).statusCode,409);
  assert.equal((await call('cards/browse',{q:'修订'})).json().data.total,1);
  const legacy=(await call('cards/query-all',{deck:'demo',limit:1})).json();
  assert.equal(legacy.total,205);
  assert.equal(legacy.data[0].deck_name,'demo');
  assert.equal((await call('cards/query-due',{deck:'demo',now:'2022-01-01T12:00:00+08:00',counts_only:true})).json().total,0);
  const card=legacy.data[0];
  const request={rating:' 3 ',event_id:'legacy-retry',now:'2030-01-02T12:00:00+08:00',response_time_ms:4000};
  const first=(await call('cards/'+card.id+'/answer',request)).json();
  assert.equal(first.data.review.reviewed_at,'2030-01-02T04:00:00Z');
  assert.deepEqual((await call('cards/'+card.id+'/answer',request)).json(),first);
  assert.equal((await call('cards/'+card.id+'/answer',{...request,response_time_ms:4100})).statusCode,409);
});

test('package-transfer compatibility uses the authenticated owner for each legacy route',async t=>{
  const calls=[];
  const transfer=createServer(async (req,res)=>{
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const body=chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
    calls.push({path:req.url,method:req.method,owner:req.headers['x-scheduler-user'],body});
    res.writeHead(req.url.endsWith('/validate') ? 409 : 200,{'content-type':'application/json'});
    res.end(JSON.stringify({data_version:'scheduler-json-v1',data:{forwarded:true}}));
  });
  await new Promise(resolve=>transfer.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise((resolve,reject)=>transfer.close(error=>error ? reject(error) : resolve())));
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'node-scheduler-transfer-'));
  t.after(()=>fs.rmdirSync(root));
  const {build}=require('./server');
  const app=await build({root,secret:'transfer-test',transferUrl:'http://127.0.0.1:'+transfer.address().port});
  t.after(()=>app.close());
  const headers={'x-scheduler-user':'alice','x-scheduler-secret':'transfer-test'};
  assert.equal((await app.inject({method:'GET',url:'/v1/export/official-apkg'})).statusCode,401);
  assert.equal((await app.inject({method:'GET',url:'/v1/export/official-apkg',headers})).statusCode,200);
  assert.equal((await app.inject({method:'POST',url:'/v1/import/validate',headers,payload:{snapshot:{user_id:'bob'}}})).statusCode,409);
  assert.deepEqual(calls,[
    {path:'/v1/export/official-apkg',method:'GET',owner:'alice',body:null},
    {path:'/v1/import/validate',method:'POST',owner:'alice',body:{snapshot:{user_id:'bob'}}}
  ]);
  assert.deepEqual(fs.readdirSync(root),[]);
});
