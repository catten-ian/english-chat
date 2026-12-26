from pathlib import Path
import hashlib
import re

for version in ('english', 'english-dev', 'english-beta', 'english-old'):
    root = Path('.deploy-review') / version
    index = root / 'index.html'
    text = index.read_text(encoding='utf-8')
    files = ['05-chat-view.js', '07-chat-actions.js', '08-selection.js', '17-practice.js']
    if version in ('english-dev', 'english-beta'):
        files += ['03-parse.js', '37-translation-grading.js']
    for file in files:
        digest = hashlib.sha256((root / 'js/app' / file).read_bytes()).hexdigest()[:16]
        pattern = r'(js/app/' + re.escape(file) + r'\?v=)[^"]+'
        text, count = re.subn(pattern, lambda m: m.group(1) + digest, text)
        if count != 1:
            raise ValueError(f'{version}/{file}: {count} references')
    index.write_text(text, encoding='utf-8', newline='\n')
print('Updated versioned asset references')
