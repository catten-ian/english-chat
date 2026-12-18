'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {startServer,login} = require('./helpers');

test('standalone selections append atomically and respect the owner preference',async t=>{
  const srv=await startServer();
  t.after(async()=>{await srv.stop();srv.cleanup()});
  const token=await login(srv.port,'test','test');
  const base='http://127.0.0.1:'+srv.port+'/api/';
  const headers={Authorization:'Bearer '+token};
  const post=(path,data)=>fetch(base+path,{headers,method:'POST',body:JSON.stringify(data)});
  const add=async word=>{
    const response=await post('vocabulary/add',{word,context:'He cuts down waste.'});
    assert.equal(response.status,200);
    return response.json();
  };
  assert.equal((await fetch(base+'vocabulary/add',{method:'POST'})).status,401);
  assert.equal((await post('vocabulary/add',{word:''})).status,400);
  const legacy={word:'example',senses:[{id:'a',text:'示例'}]};
  await post('db/vocab',[legacy]);
  const before=await fetch(base+'db/vocab',{headers});
  const results=await Promise.all(['cuts down','interesting','cuts down'].map(add));
  assert.equal(results.filter(r=>r.added).length,2);
  assert.equal(results[0].word,'cut down');
  await post('db/settings',{vocabAutoLemma:false});
  assert.deepEqual(await add('cuts down'),{word:'cuts down',added:true});
  const after=await fetch(base+'db/vocab',{headers});
  assert.notEqual(after.headers.get('etag'),before.headers.get('etag'));
  const rows=await after.json();
  assert.deepEqual(rows[0],legacy);
  assert.deepEqual(rows.map(r=>r.word).sort(),['cut down','cuts down','example','interesting']);
});

test('vocabulary and weak points reject stale devices and allow the same request to retry',async t=>{
  const srv=await startServer();
  t.after(async()=>{await srv.stop();srv.cleanup()});
  const token=await login(srv.port,'test','test');
  for(const [key,one,two] of [['weak',{a:1},{b:2}],['vocab',[{word:'a'}],[{word:'b'}]]]){
    const url='http://127.0.0.1:'+srv.port+'/api/db/'+key;
    const headers={Authorization:'Bearer '+token};
    const read=()=>fetch(url,{headers});
    const tag=(await read()).headers.get('etag');
    assert.ok(tag);
    const save=(data,match=tag)=>fetch(url,{headers:{...headers,'If-Match':match},method:'POST',body:JSON.stringify(data)});
    assert.equal((await save(one)).status,200);
    assert.equal((await save(one)).status,200);
    assert.equal((await save(two)).status,409);
    assert.deepEqual(await (await read()).json(),one);
    const currentTag=(await read()).headers.get('etag');
    assert.notEqual(currentTag,tag);
    assert.equal((await save(two,'W/')).status,409);
    // A proxy may weaken the response ETag without changing the revision.
    assert.equal((await save(two,'W/'+currentTag)).status,200);
    assert.equal((await save(two,'W/'+currentTag)).status,200);
    assert.equal((await save(one,'W/'+currentTag)).status,409);
    assert.deepEqual(await (await read()).json(),two);
  }
});
