from pathlib import Path
import hashlib
import re

for version in ('english', 'english-dev', 'english-beta', 'english-old'):
    root = Path('.deploy-review') / version
    path = root / 'server/routes/proxy.js'
    s = path.read_text(encoding='utf-8')
    old = "res.writeHead(r.status, { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(req) });"
    assert s.count(old) >= 1
    s = s.replace(old, "res.writeHead(r.status, { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(req), 'X-AI-Model': payload.model, 'Access-Control-Expose-Headers': 'X-AI-Model' });", 1)
    old = "res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', 'Connection': 'close', ...corsHeaders(req) });"
    assert s.count(old) == 1
    s = s.replace(old, "res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', 'Connection': 'close', ...corsHeaders(req), 'X-AI-Model': payload.model, 'Access-Control-Expose-Headers': 'X-AI-Model' });")
    path.write_text(s, encoding='utf-8', newline='\n')
    path = root / 'js/app/01-core.js'
    s = path.read_text(encoding='utf-8')
    old = "llmLog('call', body, content, thinking);"
    assert s.count(old) == 1
    s = s.replace(old, "llmLog('call', { ...body, model: res.headers?.get?.('X-AI-Model') || body.model }, content, thinking);")
    path.write_text(s, encoding='utf-8', newline='\n')
    path = root / 'js/app/02-agents.js'
    s = path.read_text(encoding='utf-8')
    for name in ('streamChat', 'streamDict'):
        old = "llmLog('" + name + "', body, full, '');"
        assert s.count(old) == 1
        s = s.replace(old, "llmLog('" + name + "', { ...body, model: res.headers?.get?.('X-AI-Model') || body.model }, full, '');")
    path.write_text(s, encoding='utf-8', newline='\n')
    path = root / 'index.html'
    s = path.read_text(encoding='utf-8')
    for file in ('01-core.js', '02-agents.js'):
        digest = hashlib.sha256((root / 'js/app' / file).read_bytes()).hexdigest()[:16]
        s, n = re.subn(r'(js/app/' + re.escape(file) + r'\?v=)[^"]+', lambda m: m.group(1) + digest, s)
        assert n == 1
    path.write_text(s, encoding='utf-8', newline='\n')
print('Prepared accurate model logging for four versions')
