"""Stage only original-exam data, its UI module and missing static assets."""
import hashlib
import re
import shutil
from pathlib import Path

root = Path(__file__).resolve().parents[1]
work = root / ".online-latest/exam-bank-deploy-20261120"
stage = work / "coverage-release"
stage.mkdir(exist_ok=True)
names = set((work / "remote-asset-names.txt").read_text(encoding="utf-8").splitlines())
files = ["js/shanghai-practice-bank.js", "js/app/39-question-banks.js"]
files += [str(file.relative_to(root)).replace("\\", "/")
          for folder in ("img/listening/exams", "img/exam-assets")
          for file in (root / folder).iterdir() if file.is_file() and file.name not in names]
for name in files:
    target = stage / name
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(root / name, target)
html = (work / "dev/index-before-coverage.html").read_text(encoding="utf-8")
for name in files[:2]:
    version = hashlib.sha256((root / name).read_bytes()).hexdigest()[:16]
    html = re.sub(r'(' + re.escape(name) + r'\?v=)[^"]+', r'\g<1>' + version, html)
(stage / "index.html").write_text(html, encoding="utf-8")
files.append("index.html")
(work / "coverage-file-list.txt").write_text("\n".join(files) + "\n", encoding="utf-8")
checks = [hashlib.sha256((stage / name).read_bytes()).hexdigest() + "  " + name for name in files]
(stage / "SHA256SUMS").write_text("\n".join(checks) + "\n", encoding="ascii")
print(f"Staged {len(files)} files; {sum((stage / name).stat().st_size for name in files)} bytes")
