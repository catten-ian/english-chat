'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { gzipSync } = require('node:zlib');
const { makeTutorHarness } = require('./learning-harness');
const { publicPage, publicAddress, pageAddress, extractPage, readResponse } = require('../server/services/learning-web');
const { learningPayload } = require('../server/services/learning');

const profile = { goal: 'Learn accessible web design in English' };
const link = 'https://www.w3.org/WAI/fundamentals/accessibility-intro/';
const sample = 'All users benefit from clear headings, readable text, good contrast, and more than one way to access the same information.';
const page = '<html><head><title>Learn access</title></head><body><nav>More links</nav><article><h1>Accessibility</h1>' +
  '<p>' + sample + '</p><script>never show this</script><p hidden>Invisible</p><p>Another useful sentence.</p></article></body></html>';
const clone = value => JSON.parse(JSON.stringify(value));
function setup() {
  const { context: a, values } = makeTutorHarness();
  values.set('smartLearningProfile', profile);
  a.authHeaders = () => ({});
  const calls = [];
  a.apiFetch = async (url, args) => {
    if (url === '/api/learning') return { ok: true, json: async () => ({ audio: false }) };
    calls.push([url, JSON.parse(args.body)]);
    return { ok: true, json: async () => url.endsWith('/websearch') ? { organic: [
      { title: '<b>W3C</b> article', link: link + '?utm_source=x', snippet: 'My example' },
      { title: 'duplicate', link }, { title: 'abc', link: 'javascript:alert(0)' },
      { title: 'Other', link: 'https://developer.mozilla.org/en-US/' }
    ] } : { title: 'Introduction', url: link, text: sample.repeat(62) } };
  };
  const context = a.smartLearningTutorContext(profile, '请核对 ' + link + '。');
  const options = { agent: a.smartLearningAgentState() };
  const tool = (name, args) => a.smartLearningAgentTool(name, args, profile, context, options);
  return { a, calls, values, options, context, tool };
}

test('public HTTPS reader follows verified publisher links and extracts text without markup or page actions', async () => {
  const visits = [];
  const result = await extractPage('https://www.w3.org/start', null, async url => {
    visits.push(url.href);
    if (visits.length === 1) return { redirect: '/WAI/fundamentals/accessibility-intro/' };
    return { html: page };
  });
  assert.equal(result.url, link);
  assert.equal(result.title, 'Learn access');
  assert.ok(result.text.includes(sample));
  assert.doesNotMatch(result.text, /never show|Invisible|<p>|More links/);
  assert.equal(visits.length, 2);
  assert.equal((await extractPage(link, null, async () => ({ html: 'Too short', plain: true }))).error, 'no_text');
  const large = await extractPage(link, null, async () => ({ html: sample.repeat(700), plain: true }));
  assert.equal(large.text.length, 48000);
  assert.ok(large.truncated);
});

test('only anonymous public pages are allowed and every redirect is checked, even with a cached source ID', async () => {
  assert.equal(publicPage(link + '?utm_source=learning#intro').href, link);
  for (const url of ['file:///hello', 'http://www.w3.org', 'https://www.w3.org:9000/', 'https://localhost/',
    'https://192.168.0.1/', 'https://[::1]/', link + '?token=private', 'https://a@www.w3.org']) {
    assert.equal(publicPage(url), null);
  }
  for (const ip of ['127.0.0.1', '0.0.0.0', '::', '::1', '::ffff:127.0.0.1', '169.254.1.5', '192.0.2.10',
    '10.0.0.1', '172.17.0.1', 'fd00::1234', 'fe80::abcd', '2001:db8::1234']) assert.equal(publicAddress(ip), false);
  assert.equal(publicAddress('1.1.1.1'), true);
  assert.equal(publicAddress('2606:4700:4700::1111'), true);
  const signal = new AbortController().signal;
  await assert.rejects(pageAddress('www.w3.org', signal, async () => [{ address: '1.1.1.1' }, { address: '127.0.0.1' }]), /restricted_url/);
  let calls = 0;
  const denied = await extractPage(link, signal, async () => { calls++; return { redirect: 'https://localhost/' }; });
  assert.equal(denied.error, 'restricted_url');
  assert.equal(calls, 1);
  const controller = new AbortController();
  controller.abort();
  assert.equal((await extractPage(link, controller.signal, () => assert.fail())).error, 'cancelled');
});

test('the reader accepts ordinary gzip text, rejects downloads and limits bytes after decoding', async () => {
  function response(value, type = 'text/html') {
    const stream = Readable.from([gzipSync(value)]);
    stream.statusCode = 200;
    stream.headers = { 'content-type': type, 'content-encoding': 'gzip' };
    return stream;
  }
  assert.equal((await readResponse(response(page))).html, page);
  await assert.rejects(readResponse(response('abc', 'application/pdf')), /unsupported_page/);
  await assert.rejects(readResponse(response('x'.repeat(2100000))), /page_too_large/);
});

test('web tools honor account and lesson settings, restrict links to the current learner turn, and avoid sending private material', async () => {
  const { a, values, context, tool, calls } = setup();
  const names = ctx => learningPayload({ action: 'tutor', context: clone(ctx), toolRounds: [] }).tools.map(t => t.function.name);
  assert.ok(names(context).includes('web_search'));
  assert.ok(names(context).includes('extract_webpage'));
  assert.equal((await tool('extract_webpage', { url: 'https://www.example.org/' })).error, 'unknown_source');
  assert.equal((await tool('web_search', { query: 'Email someone@example.org' })).error, 'invalid_query');
  values.set('smartLearningWebProvider', 'brave');
  assert.equal(a.smartLearningWebMenu(profile).provider, 'brave');
  assert.equal((await tool('web_search', { query: 'public information' })).error, 'web_disabled');
  values.set('searchProvider', 'none');
  assert.equal(a.smartLearningWebMenu(profile), undefined);
  values.set('searchProvider', 'minimax');
  assert.ok(!names(a.smartLearningTutorContext(profile, '请不要联网，先讲原理。')).includes('web_search'));
  values.set('smartLearningWebEnabled', false);
  assert.ok(!names(a.smartLearningTutorContext(profile, '请讲语法。')).includes('extract_webpage'));
  assert.equal(calls.length, 0);
});

test('search results are deduplicated and extraction is paged locally, with verified citations only', async () => {
  const { a, options, tool, calls } = setup();
  const found = await tool('web_search', { query: 'Web Accessibility Initiative', provider: 'brave' });
  assert.equal(found.results.length, 2);
  assert.deepEqual(calls[0], ['/api/proxy/websearch', { q: 'Web Accessibility Initiative', provider: 'minimax' }]);
  assert.equal(found.results[0].title, 'W3C article');
  const first = await tool('extract_webpage', { id: 'web-1', length: 800 });
  const second = await tool('extract_webpage', { id: 'web-1', offset: first.nextOffset, length: 800 });
  assert.equal(first.text + second.text, sample.repeat(62).slice(0, 1600));
  assert.equal(calls.length, 2);
  assert.deepEqual(clone(a.smartLearningCitations(['web-2', 'fake-id', 'web-1', 'web-1'], options.agent)), [
    { title: 'Other', url: 'https://developer.mozilla.org/en-US/', read: false },
    { title: 'Introduction', url: link, read: true }
  ]);
  assert.equal((await tool('extract_webpage', { id: 'web-1', offset: -1 })).error, 'invalid_offset');
  const direct = setup();
  assert.equal((await direct.tool('extract_webpage', { url: link })).url, link);
  assert.equal(direct.calls.length, 1);
});

test('a completed search/read/teach run stores safe actions and links, never the raw result or reasoning', async () => {
  const { a, values } = setup();
  const call = (id, name, args) => ({ toolCalls: [{ type: 'function', id, function: { name, arguments: JSON.stringify(args) } }],
    reasoning_content: 'NEVER_LOG_THOUGHT' });
  a.callAPI = async (_, opts) => {
    const n = opts.learningToolRounds.length;
    if (!n) return call('one', 'web_search', { query: 'UNSAVED_SEARCH_QUERY' });
    if (n === 1) return call('two', 'extract_webpage', { id: 'web-1' });
    return call('three', 'teach', { reply: '试着从自己的日常生活中举一个例子。', citations: ['web-1'] });
  };
  await a.smartLearningSendMessage('请查无障碍设计。');
  const row = values.get('smartLearningTutor').at(-1);
  assert.equal(row.citations[0].read, true);
  assert.equal(row.execution.status, 'done');
  assert.ok(row.execution.steps.every(step => step.state === 'done' && step.ms >= 0));
  assert.doesNotMatch(JSON.stringify(row), /UNSAVED_SEARCH_QUERY|All users benefit|NEVER_LOG_THOUGHT|snippet/);
  assert.ok(!JSON.stringify(a.smartLearningTutorContext(profile, '继续')).includes('NEVER_LOG_THOUGHT'));
  a.actions['smart-learning-actions-toggle']();
  assert.equal(a.smartLearningActionPrefs().visible, false);
  a.actions['smart-learning-actions-toggle']();
  assert.equal(a.smartLearningActionPrefs().visible, true);
});

test('a stop aborts in-flight reading without committing an answer, and the next turn is independent', async () => {
  const { a, values } = setup();
  let started;
  const running = new Promise(resolve => { started = resolve; });
  const api = a.apiFetch;
  a.apiFetch = (path, opts) => path !== '/api/learning/extract' ? api(path, opts) : new Promise((_, reject) => {
    started();
    opts.signal.addEventListener('abort', () => reject(new Error('cancelled')));
  });
  a.callAPI = async () => ({ toolCalls: [{ type: 'function', id: 'one', function: { name: 'extract_webpage', arguments: JSON.stringify({ url: link }) } }] });
  const pending = a.smartLearningSendMessage('先读这篇 ' + link);
  await running;
  a.smartLearningCancelRequests();
  await pending;
  assert.equal(values.get('smartLearningTutor').length, 1);
  a.callAPI = async () => JSON.stringify({ reply: '接下来只看课文。' });
  await a.smartLearningSendMessage('请不用联网。');
  const row = values.get('smartLearningTutor').at(-1);
  assert.equal(row.execution.status, 'done');
  assert.equal(row.citations, undefined);
});

test('programs see only the parts actually read, without duplicating overlapping page slices', async () => {
  const { a, options, tool, context, values } = setup();
  const data = () => a.smartLearningAnalysisData('webpage', profile, options, { sourceId: 'web-1' }, context);
  await tool('web_search', { query: 'W3C' });
  assert.throws(data, /no_material/);
  await tool('extract_webpage', { id: 'web-1', offset: 400, length: 800 });
  await tool('extract_webpage', { id: 'web-1', offset: 200, length: 700 });
  await tool('extract_webpage', { id: 'web-1', offset: 1800, length: 500 });
  const text = sample.repeat(62);
  assert.equal(data(), text.slice(200, 1200) + '\n' + text.slice(1800, 2300));
  values.set('smartLearningWebEnabled', false);
  assert.throws(data, /no_material/);
});
