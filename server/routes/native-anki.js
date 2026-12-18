/* Authenticated gateway to the explicitly local native scheduler. */
'use strict';

const { sendJson, readBody } = require('../helpers');
const { createNativeAnkiAdapter } = require('../services/native-anki');

function adapterFromEnv() {
  return createNativeAnkiAdapter({
    url: process.env.AI_EN_SCHEDULER_URL,
    transferUrl: process.env.AI_EN_SCHEDULER_TRANSFER_URL,
    secret: process.env.AI_EN_SCHEDULER_SECRET,
    timeoutMs: process.env.AI_EN_SCHEDULER_TIMEOUT_MS
  });
}

function disabled(res, req, adapter) {
  sendJson(res,503,{error:'native_scheduler_disabled',reason:adapter.reason || 'not configured'},req);
}

function parseBody(req,res,limit) {
  return readBody(req,limit).then(body => {
    if (!body) { sendJson(res,413,{error:'body_too_large'},req); return null; }
    try {
      const parsed = JSON.parse(body.toString('utf8') || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('body must be an object');
      return parsed;
    } catch (error) {
      sendJson(res,400,{error:'invalid_json',message:error.message},req);
      return null;
    }
  });
}

async function nativeAnki(req,res) {
  if (!req || !req.uid) return sendJson(res,401,{error:'unauthorized'},req);
  const adapter = adapterFromEnv();
  if (!adapter.enabled) return disabled(res,req,adapter);
  const userId = String(req.uid);
  const url = new URL(req.url,'http://localhost');
  const match = url.pathname.match(/^\/api\/native-anki\/cards\/([^/]+)\/answer$/);
  try {
    if (req.method === 'GET' && url.pathname === '/api/native-anki/health')
      return sendJson(res,200,await adapter.health(),req);
    if (req.method === 'GET' && url.pathname === '/api/native-anki/decks')
      return sendJson(res,200,await adapter.listDecks(userId),req);
    if (req.method === 'GET' && url.pathname === '/api/native-anki/export')
      return sendJson(res,200,await adapter.exportSnapshot(userId),req);
    if (req.method === 'GET' && url.pathname === '/api/native-anki/export/apkg')
      return sendJson(res,200,await adapter.exportPackage(userId),req);
    if (req.method === 'GET' && url.pathname === '/api/native-anki/export/official-apkg')
      return sendJson(res,200,await adapter.exportOfficialPackage(userId),req);

    const actions = new Map([
      ['/api/native-anki/import/validate',['validateSnapshot',12*1024*1024]],
      ['/api/native-anki/import/snapshot',['importSnapshot',12*1024*1024]],
      ['/api/native-anki/import/apkg',['importPackage',12*1024*1024]],
      ['/api/native-anki/import/official-apkg',['importOfficialPackage',12*1024*1024]],
      ['/api/native-anki/notes',['createNote',2*1024*1024]],
      ['/api/native-anki/cards/due',['dueCards',256*1024]],
      ['/api/native-anki/cards/all',['allCards',256*1024]],
      ['/api/native-anki/cards/preview',['preview',64*1024]],
      ['/api/native-anki/learning/events',['recordLearning',16*1024]],
      ['/api/native-anki/pace',['paceEstimate',64*1024]],
      ['/api/native-anki/mastery',['crossScenarioMastery',64*1024]],
      ['/api/native-anki/cards/browse',['browseCards',64*1024]],
      ['/api/native-anki/cards/suspend',['suspendCard',64*1024]],
      ['/api/native-anki/deck-options/get',['deckOptions',64*1024]],
      ['/api/native-anki/deck-options/save',['saveDeckOptions',64*1024]],
      ['/api/native-anki/deck-options/optimize',['optimizeDeckOptions',64*1024]],
      ['/api/native-anki/cards/update',['updateCard',2*1024*1024]]
    ]);
    if (req.method === 'POST' && actions.has(url.pathname)) {
      const [method,limit] = actions.get(url.pathname);
      const body = await parseBody(req,res,limit);
      if (!body) return;
      return sendJson(res,200,await adapter[method](userId,body),req);
    }
    if (req.method === 'POST' && match) {
      const body = await parseBody(req,res,64*1024);
      if (!body) return;
      let cardId;
      try { cardId = decodeURIComponent(match[1]); }
      catch (_) { return sendJson(res,400,{error:'invalid_card_id'},req); }
      return sendJson(res,200,await adapter.answer(userId,cardId,body),req);
    }
    return sendJson(res,404,{error:'not found'},req);
  } catch (error) {
    const status = Number(error.status || error.statusCode) || (error.code === 'scheduler_disabled' ? 503 : 400);
    return sendJson(res,status,{error:error.code || 'native_scheduler_error',message:error.message},req);
  }
}
module.exports = {nativeAnki};

