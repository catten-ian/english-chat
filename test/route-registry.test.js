'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {dispatchPublic,dispatchAuthenticated,publicRoutes,authenticatedRoutes,dynamicRoutes} = require('../server/routes/registry');

test('API registry keeps public and authenticated endpoints in separate groups',async()=>{
  for(const pathname of ['/api/health','/api/auth/login','/api/music/list']) {
    assert.ok(publicRoutes.has('GET '+pathname) || publicRoutes.has('POST '+pathname),pathname+' is registered as public');
  }
  for(const pathname of ['/api/auth/me','/api/db/vocab','/api/learning/events','/api/proxy/chat']) {
    assert.ok(!publicRoutes.has('GET '+pathname) && !publicRoutes.has('POST '+pathname),pathname+' must not be public');
  }
  for(const pathname of ['/api/auth/me','/api/proxy/chat','/api/feedback']) {
    assert.ok(authenticatedRoutes.has('GET '+pathname) || authenticatedRoutes.has('POST '+pathname),pathname+' is registered behind auth');
  }
  assert.ok(dynamicRoutes.some(([,pattern])=>pattern.test('/api/db/vocab')));
  assert.ok(dynamicRoutes.some(([,pattern])=>pattern.test('/api/gaokao/question/123')));
});

test('route dispatch handles registered public paths and leaves unknown ones for 404 handling',async()=>{
  let status,body;
  const res={writeHead(code){status=code},end(text){body=text}};
  assert.equal(await dispatchPublic('GET','/api/health',{},res),true);
  assert.equal(status,200);
  assert.equal(JSON.parse(body).status,'ok');
  assert.equal(await dispatchPublic('GET','/api/auth/me',{},res),false);
  assert.equal(await dispatchAuthenticated('GET','/api/not-real',{},res),false);
});
