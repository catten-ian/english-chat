from pathlib import Path
import re

root = Path('.deploy-review')
versions = ['english', 'english-dev', 'english-beta', 'english-old']

def replace_once(text, old, new, label):
    if text.count(old) != 1:
        raise ValueError(f'{label}: found {text.count(old)} matches')
    return text.replace(old, new, 1)

for version in versions:
    folder = root / version
    proxy = folder / 'server/routes/proxy.js'
    s = proxy.read_text(encoding='utf-8')
    s = replace_once(s, "const { db } = require('../db');", "const { db } = require('../db');\nconst gradingRoute = require('../services/responses-fallback');", version)
    start = s.index('  const upstream = resolveProvider(', s.index('function prepareChatPayload')) if version in ('english', 'english-old') else s.index('  // 新请求默认走站点', s.index('function prepareChatPayload'))
    end = s.index('  // Credentials and accounting flags', start)
    s = s[:start] + "  const upstream = gradingRoute.provider();\n  if (!upstream.configured) return { status: 503, error: 'provider_not_configured', provider: upstream.id };\n  const gift = true;\n  const payload = { ...input, model: gradingRoute.DEFAULT_MODEL(), stream: !!stream };\n" + s[end:]
    if version == 'english-old':
        start = s.index('  let r;\n', s.index('async function chat(req, res)'))
        end = s.index('  // 用量记账', start)
        s = s[:start] + "  const routed = await gradingRoute.chat(upstream, payload, proxyRequest, req.signal);\n  const r = routed.response;\n  finishGiftCall(quota.reservationId, r?.status || 502);\n" + s[end:]
    else:
        s = re.sub(r'await chatUpstreamWithFallback\(upstream, payload(?:, req\.signal)?\)', 'await gradingRoute.chat(upstream, payload, proxyRequest, req.signal)', s, count=1)
    start = s.index('    upstreamResponse = await fetch(', s.index('async function chatStream'))
    end = s.index('\n  } catch (e) {', start)
    s = s[:start] + '    upstreamResponse = await gradingRoute.stream(upstream, payload, ctrl.signal);' + s[end:]
    proxy.write_text(s, encoding='utf-8', newline='\n')

    selection = folder / 'js/app/08-selection.js'
    s = selection.read_text(encoding='utf-8')
    needle = 'async function translateSelection(text, isSentence, isPhrase, contextBlock) {'
    s = replace_once(s, needle, needle + "\n  if (/^(?:评分|分析|翻译|请求)失败\\s*[:：]/.test(String(text || '').trim())) return;", version)
    selection.write_text(s, encoding='utf-8', newline='\n')

    practice = folder / 'js/app/17-practice.js'
    s = practice.read_text(encoding='utf-8').replace('esc(raw.substring(0, 300))', 'esc(raw)')
    if version in ('english', 'english-old'):
        s = replace_once(s, '  const filtered = items.filter(({ catKey, catIdx, item }) => {', '  const uniqueItems = trUniqueDeploymentItems(items);\n  const filtered = uniqueItems.filter(({ catKey, catIdx, item }) => {', version)
        s = s.replace('  const total = items.length;', '  const total = uniqueItems.length;').replace('  const answeredCount = items.filter(', '  const answeredCount = uniqueItems.filter(')
        helper = "\nfunction trUniqueDeploymentItems(items) {\n  const seen = new Set();\n  return items.filter(entry => { const key = String(entry.item?.zh || '').normalize('NFKC').replace(/[\\s\\p{P}\\p{S}]/gu, ''); if (!key) return true; if (seen.has(key)) return false; seen.add(key); return true; });\n}\n"
        s += helper
        # Random selection keeps the original category/index used by history.
        if version == 'english':
            s = replace_once(s, '  let pool = candidates;', '  let pool = trUniqueDeploymentItems(candidates);', version)
            s = s.replace('if (trOnlyNew) pool = candidates.filter(', 'if (trOnlyNew) pool = pool.filter(')
        else:
            s = replace_once(s, "  if (!pool.length) { toastMsg('所选题库为空'); return null; }", "  const indexed = trUniqueDeploymentItems(pool.map((item, catIdx) => ({item, catIdx})));\n  if (!indexed.length) { toastMsg('所选题库为空'); return null; }", version)
            s = replace_once(s, '  const idx = Math.floor(Math.random() * pool.length);\n  return { item: pool[idx], catKey: poolKey, catIdx: idx, pool: pool };', '  const choice = indexed[Math.floor(Math.random() * indexed.length)];\n  return { item: choice.item, catKey: poolKey, catIdx: choice.catIdx, pool: pool };', version)
        s = s.replace("if (!obj) html += '<div class=\"pf-item red\" style=\"margin-top:10px\">⚠️ 解析失败，请重试</div>';", "if (!obj) html += '<div class=\"pf-item red\" style=\"margin-top:10px\">⚠️ 解析失败，请重试。原始响应：<pre style=\"white-space:pre-wrap;overflow-wrap:anywhere\">' + esc(raw) + '</pre></div>';" )
    practice.write_text(s, encoding='utf-8', newline='\n')

    chat = folder / 'js/app/07-chat-actions.js'
    s = chat.read_text(encoding='utf-8')
    s = replace_once(s, "analysis: null, error: '分析失败，请重试', corrections:", "analysis: null, error: '分析失败，请重试', rawResponse: analysisRaw, corrections:", version)
    chat.write_text(s, encoding='utf-8', newline='\n')
    view = folder / 'js/app/05-chat-view.js'
    s = view.read_text(encoding='utf-8')
    needle = "      html += '<div class=\"empty\" style=\"margin-top:10px;color:var(--red)\">⚠️ ' + esc(parsed.error) + '</div>';"
    s = replace_once(s, needle, needle + "\n      if (parsed.rawResponse) html += '<div>模型原始响应：<pre style=\"white-space:pre-wrap;overflow-wrap:anywhere\">' + esc(parsed.rawResponse) + '</pre></div>';", version)
    view.write_text(s, encoding='utf-8', newline='\n')
    if version in ('english-dev', 'english-beta'):
        parse = folder / 'js/app/03-parse.js'
        s = parse.read_text(encoding='utf-8')
        s = replace_once(s, '  let lastError;\n  for (let attempt = 0; attempt < 2; attempt++) {', "  let lastError;\n  let lastRaw = '';\n  for (let attempt = 0; attempt < 2; attempt++) {", version)
        s = replace_once(s, '    if (obj) return { obj, raw };\n    if (attempt === 0', '    if (obj) return { obj, raw };\n    if (raw) lastRaw = raw;\n    if (attempt === 0', version)
        s = replace_once(s, '  throw lastError;\n}', '  if (lastRaw) lastError.rawResponse = lastRaw;\n  throw lastError;\n}', version)
        parse.write_text(s, encoding='utf-8', newline='\n')
        grade = folder / 'js/app/37-translation-grading.js'
        s = grade.read_text(encoding='utf-8')
        needle = 'submission.html = buildTranslationFeedbackHtml(submission, null, submission.error);'
        s = replace_once(s, needle, "submission.html = buildTranslationFeedbackHtml(submission, null, submission.error) + (e.rawResponse ? '<div>模型原始响应：<pre style=\"white-space:pre-wrap;overflow-wrap:anywhere\">' + esc(e.rawResponse) + '</pre></div>' : '');", version)
        grade.write_text(s, encoding='utf-8', newline='\n')
print('Prepared four version-specific patches')
