'use strict';

// Parse a bounded snapshot off the main server thread. There is no browser,
// JS execution, network loading of assets or reuse of a signed-in session.
const { parentPort, workerData } = require('node:worker_threads');
const { parseHTML } = require('linkedom');
const { Readability } = require('@mozilla/readability');

function clean(value) {
  return String(value || '').replace(/[\x00-\x08\x0b-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

function bodyText(root) {
  if (!root) return '';
  const blocks = root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,tr,dt,dd,figcaption');
  const paragraphs = [];
  for (const el of blocks) {
    if (el.querySelector('p,li,tr,blockquote,pre')) continue;
    const value = clean(el.textContent);
    if (value && paragraphs.at(-1) !== value) paragraphs.push(value);
  }
  return paragraphs.join('\n') || clean(root.textContent);
}

function readablePage({ html, plain }) {
  let title = '', text = '';
  if (plain) text = clean(html);
  else {
    const { document } = parseHTML(html);
    document.querySelectorAll('script,style,template,noscript,iframe,svg,form,nav,footer,aside,dialog,canvas,video,audio,[hidden],[aria-hidden="true"]').forEach(el => el.remove());
    title = clean(document.querySelector('title')?.textContent || document.querySelector('h1')?.textContent);
    const main = document.querySelector('article, main, [role="main"]');
    const fallback = bodyText(main || document.body);
    let parsed;
    try { parsed = new Readability(document, { charThreshold: 180, maxElemsToParse: 14000, disableJSONLD: true }).parse(); } catch (_) {}
    if (parsed?.content) {
      const result = parseHTML('<html><body>' + parsed.content + '</body></html>');
      text = bodyText(result.document.body);
      title = clean(parsed.title) || title;
    }
    if (!text || text.length < 120 || main && text.length < fallback.length * .45) text = fallback;
  }
  if (text.length < 60 || /^(?:just a moment|access denied|verify (?:that )?you are human|captcha|sign in to continue)/i.test(title || text)) return null;
  return { title: title.slice(0, 180), text: text.slice(0, 48000), truncated: text.length > 48000 };
}

if (parentPort) parentPort.postMessage(readablePage(workerData));
module.exports = { readablePage };
