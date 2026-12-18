'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash, timingSafeEqual } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const Fastify = require('fastify');
const { schedulerPromise } = require('@english/fsrs');
const { cardsFor, check } = require('./cards');
const { insights } = require('./insights');
const data_version = 'scheduler-json-v1';
const shardIndex = (uid, count) => Number(createHash('sha256').update(uid).digest().readBigUInt64BE() % BigInt(count));

async function build({ root, secret, shards = 4, transferUrl }) {
  check(root && secret && Number.isInteger(shards) && shards > 0 && shards <= 1024, '需要指定数据目录、密钥和有效分片数');
  await schedulerPromise;
  const app = Fastify({ bodyLimit: 2 * 1024 * 1024 });
  const transfer = transferUrl ? new URL(transferUrl) : null;
  check(!transfer || (transfer.protocol === 'http:' && ['127.0.0.1','localhost'].includes(transfer.hostname) &&
    !transfer.username && !transfer.password && transfer.pathname === '/' && !transfer.search && !transfer.hash),
  '导入导出兼容服务必须监听本机 HTTP 地址');
  const expectedSecret = Buffer.from(secret);
  function authorize(req) {
    const uid = req.headers['x-scheduler-user'];
    const supplied = Buffer.from(String(req.headers['x-scheduler-secret'] || ''));
    check(supplied.length === expectedSecret.length && timingSafeEqual(supplied,expectedSecret) &&
      typeof uid === 'string' && uid.trim() === uid && uid.length > 0 && uid.length <= 128,'unauthorized',401);
    return uid;
  }
  const schema = fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8');
  const databases = new Map();
  fs.mkdirSync(root,{recursive:true});
  const shardFile = index => 'shard-' + String(index).padStart(4,'0') + '.db';
  const expectedFiles = new Set(Array.from({length:shards}, (_,index) => shardFile(index)));
  const files = fs.readdirSync(root).filter(name => /^shard-\d+\.db$/.test(name));
  check(files.every(name => expectedFiles.has(name)), '分片数量不匹配，停止启动');
  const openShard = index => {
    if (databases.has(index)) return databases.get(index);
    const file = path.join(root, shardFile(index));
    const exists = fs.existsSync(file);
    const db = new DatabaseSync(file);
    try {
      db.exec('PRAGMA busy_timeout=5000');
      if (exists) {
        check(db.prepare("SELECT value FROM scheduler_meta WHERE key='schema_version'").get()?.value === '2',
          '仅支持已迁移的 v2 数据库');
        const storedCount = db.prepare("SELECT value FROM scheduler_meta WHERE key='node_shard_count'").get();
        check(!storedCount || Number(storedCount.value) === shards, '分片数量不匹配，停止启动');
        if (!storedCount) {
          const owners = db.prepare('SELECT user_id FROM decks UNION SELECT user_id FROM scheduler_events');
          for (const {user_id} of owners.iterate()) {
            check(shardIndex(user_id, shards) === index, '账户分片不匹配，停止启动');
          }
        }
      }
      db.exec('PRAGMA journal_mode=WAL');
      db.exec(schema);
      db.prepare("INSERT OR IGNORE INTO scheduler_meta(key,value) VALUES ('node_shard_count',?)").run(String(shards));
      databases.set(index,db);
      return db;
    } catch (error) {
      db.close();
      throw error;
    }
  };
  app.addHook('onClose',async () => { for (const db of databases.values()) db.close(); });
  try {
    for (let index=0; index<shards; index++) if (files.includes(shardFile(index))) openShard(index);
  } catch (e) { await app.close(); throw e; }
  app.get('/health',async () => ({ ok:true, data_version, storage_mode:'sqlite-user-sharded', schema_version:2,
    scaling_status:'horizontal-ready-user-sharding', shard_count:shards, algorithm:'FSRS-7', runtime:'node',
    scheduler_version:'0.2.0', fsrs_parameters_version:'ts-fsrs-6.0.1-fsrs-7-deck-v1',
    shard_hash:'sha256-prefix64-mod', shard_root_configured:true }));
  const route = (url, fn, method = 'POST') => app.route({url:'/v1/'+url, method, handler:async req => {
    const uid = authorize(req);
    const index = shardIndex(uid, shards);
    const db = openShard(index);
    const body = req.body || {};
    check(body && typeof body === 'object' && !Array.isArray(body), '请求正文必须是对象');
    const p = { ...body, deck_name: body.deck_name ?? body.deck };
    const result = await fn(cardsFor(db, uid),p,req.params,insights(db,uid,p.deck_name));
    return { data_version, ...result };
  }});
  app.setErrorHandler((error, req, reply) => {
    const status = error.statusCode || 500;
    reply.code(status).send({ error:status === 409 ? 'conflict' : 'scheduler_error',
      message:status >= 500 ? '调度器处理失败' : error.message });
  });
  route('decks', c => ({ data:c.decks() }), 'GET');
  route('notes', (c,p) => ({ data:c.create(p) }));
  for (const kind of ['all','due']) route('cards/query-'+kind, (c,p) => {
    const due = kind === 'due';
    if (p.counts_only) return c.counts(due,p.deck_name,p.now);
    const { cards, total } = c.browse({ limit: due ? 20 : 200, ...p },due);
    return {data:cards,total};
  });
  route('cards/browse', (c,p) => ({ data:{...c.browse(p),decks:c.decks()} }));
  route('cards/update', (c,p) => ({ data:c.edit(p) }));
  route('cards/preview', async (c,p) => ({ data:await c.preview(p.card_id,p.now) }));
  route('cards/:id/answer', async (c,p,{id}) => ({ data:await c.answer(id,p) }));
  route('cards/suspend', (c,p) => ({ data:c.suspend(p) }));
  route('deck-options/get', (c,p) => ({ data:c.readOptions(p.deck_name) }));
  route('deck-options/save', (c,p) => ({ data:c.updateOptions(p) }));
  route('deck-options/optimize', async (c,p) => ({ data:await c.optimize(p) }));
  route('learning/events', (c,p,params,i) => ({ data:i.record(p) }));
  route('pace/estimate', (c,p,params,i) => ({ data:i.pace(p.new_limit,p.now) }));
  route('mastery/cross-scenario', (c,p,params,i) => ({ data:i.mastery() }));
  if (transfer) {
    const routes = {
      GET: ['export','export/apkg','export/official-apkg'],
      POST: ['import/preview','import/commit','import/validate','import/snapshot','import/apkg','import/official-apkg']
    };
    for (const [method, names] of Object.entries(routes)) for (const name of names) {
      const url = '/v1/' + name;
      app.route({method,url,bodyLimit:12 * 1024 * 1024,handler:async (req,reply) => {
        const uid = authorize(req);
        const headers = {'x-scheduler-user':uid,'x-scheduler-secret':secret, 'accept':'application/json'};
        const body = method === 'POST' ? JSON.stringify(req.body ?? {}) : undefined;
        if (body !== undefined) headers['content-type'] = 'application/json';
        let response;
        try {
          response = await fetch(new URL(url,transfer),{method,headers,body,redirect:'error',signal:AbortSignal.timeout(60_000)});
          const result = await response.json();
          return reply.code(response.status).send(result);
        } catch {
          return reply.code(502).send({error:'transfer_unavailable',message:'导入导出服务暂不可用'});
        }
      }});
    }
  }
  return app;
}

if (require.main === module) {
  build({ root:process.env.SCHEDULER_DATA_DIR, secret:process.env.AI_EN_SCHEDULER_SECRET,
    shards:Number(process.env.SCHEDULER_SHARDS || 4),transferUrl:process.env.SCHEDULER_TRANSFER_URL })
    .then(app => app.listen({host:'127.0.0.1',port:Number(process.env.SCHEDULER_PORT || 8092)}))
    .then(console.log).catch(error => { console.error(error); process.exitCode=1; });
}
module.exports = {build};
