#!/usr/bin/env python3
"""Validate and append local Shanghai 2025/26 second-mock papers.

Supply --source to rebuild the selected staging directories, or omit it to
validate already reviewed JSON and assets. Changes require --apply. Existing
exercise IDs, ordering, media, and historical source coverage are preserved.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import runpy
import tempfile
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BANK = Path("js/shanghai-practice-bank.js")
COVERAGE = Path("scripts/shanghai-practice-coverage.json")
PREFIX = "window.SHANGHAI_PRACTICE_BANK = "
BUILDERS = {
    "written": "mock2_written.py",
    "listening": "mock2_listening.py",
    "speaking": "import-mock2-speaking.py",
}
BASE = runpy.run_path(str(Path(__file__).with_name("build-shanghai-practice-bank.py")))
FILES = re.compile(r"^img/(?:exam-assets|listening/exams)/[\w.-]+\.(?:png|jpe?g|gif|webp|mp3|m4a|mp4|wav)$", re.I)


def serialize(data, pretty=False):
    return json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2 if pretty else None,
                      separators=None if pretty else (",", ":"))


def read_parts(stage, parts, source=None):
    for part in parts:
        folder = stage / part
        if source:
            folder.mkdir(parents=True, exist_ok=True)
            module = runpy.run_path(str(Path(__file__).with_name(BUILDERS[part])))
            module["build_" + part](source, folder)
        data = json.loads((folder / (part + ".json")).read_text(encoding="utf-8"))
        if part == "speaking" and (folder / "generated-voices.json").exists():
            module = runpy.run_path(str(Path(__file__).with_name(BUILDERS[part])))
            module["attach_generated_voices"](data, folder)
        if part != "written":
            data = {part: data}
        for kind, rows in data.items():
            if part == "written" and kind in ("speaking", "listening"):
                raise ValueError(f"Unexpected oral/listening rows in {part} import")
            for row in rows:
                yield folder, kind, row


def content_key(kind, row):
    # The main builder hashes the passage or prompt; original listening papers
    # use the ordered option text. Recompute even for rows retaining older IDs
    # (including summaries, refreshed figures, and edited writing directions).
    body = row.get("passage") or row.get("prompt") or ""
    if kind == "listening":
        original = []
        for question in row["questions"]:
            order = question.get("sourceOrder", "ABCD")
            if sorted(order) != list("ABCD"):
                raise ValueError(f"Invalid printed choice order in {row['id']}")
            original.extend(option for _, option in sorted(zip(order, question["options"])))
        body = " ".join(original)
    body = re.sub(r"\[\[exam-u:([^\[\]\r\n]{1,500})\]\]", r"\1", body)
    normalized = re.sub(r"[^\w]+", "", unicodedata.normalize("NFKC", body).casefold())
    if not normalized:
        raise ValueError(f"Missing material in {row['id']}")
    return "sh-exam:" + kind + ":" + BASE["digest"](normalized)


def assets(row):
    names = {"img/exam-assets/" + name for name in BASE["IMAGE"].findall(serialize(row))}
    if row.get("audioFile"):
        names.add(row["audioFile"])
    for track in row.get("recordings", []):
        names.add(track["file"])
    for task in row.get("timedTasks", []):
        for clip in [task.get("examOpening"), task.get("intro"), *task["audio"]]:
            if not clip:
                continue
            if clip.get("file"):
                names.add(clip["file"])
            elif not (row.get("practiceOnly") and clip.get("ttsText") and clip.get("provider") == "elevenlabs"):
                raise ValueError(f"Missing audio for {task['id']}")
            if clip.get("ttsText") and not row.get("practiceOnly"):
                raise ValueError(f"Generated audio in a full paper: {task['id']}")
        names.update(task[key] for key in ("reportPassage", "introVideo", "promptVideo") if task.get(key))
        names.update(task.get("examFigures", []))
    if any(not FILES.fullmatch(name) for name in names):
        raise ValueError(f"Invalid media reference in {row['id']}")
    return sorted(names)


def answer_count(kind, row):
    if kind == "speaking":
        return len(row["timedTasks"])
    if kind == "six-four":
        return len(row["answers"])
    if kind in ("writing", "translate", "summary"):
        return 1
    return len(row["questions"])


def validate(kind, row):
    if (row.get("sourceType") != "mock2" or row.get("year") not in (2025, 2026) or
            not all(row.get(k) for k in ["id", "title", "origin", "paperTitle", "category"])):
        raise ValueError(f"Unexpected original-paper metadata: {row.get('id')}")
    count = answer_count(kind, row)
    if not count or (kind == "listening" and count != 20):
        raise ValueError(f"Incomplete {kind} group {row['id']}")
    if kind in ("reading", "cloze", "listening"):
        for q in row["questions"]:
            if (len(q["options"]) != 4 or any(not x.strip() for x in q["options"]) or
                    type(q["answer"]) is not int or not 0 <= q["answer"] < 4):
                raise ValueError(f"Invalid choice key or options in {row['id']}")
    if kind in ("grammar", "eleven-ten", "cloze", "six-four"):
        markers = list(map(int, re.findall(r"\[(\d+)\]", row["passage"])))
        if markers != list(range(1, count+1)):
            raise ValueError(f"Blank numbering mismatch for {row['id']}")
    if kind == "speaking":
        for task in row["timedTasks"]:
            if task["groupId"] != row["id"] or (task["needsAudio"] and not task["audio"]):
                raise ValueError(f"Unplayable speaking task {task['id']}")
            if not row.get("practiceOnly") and not task["references"]:
                raise ValueError(f"Missing scoring references in a full paper: {task['id']}")
            is_open_response = task["section"] == "D" or (task["section"] == "F" and task["id"].endswith(":2"))
            if is_open_response and (any(task.get(key) for key in ("keywords", "keypoints", "iseReference"))
                                     or re.search(r"\[keypoint\]", serialize(task), re.I)):
                raise ValueError(f"Unexpected keywords for an open response: {task['id']}")


def refresh_coverage(report, bank, written_folders):
    # Older coverage predates the speaking PDF supplement. Derive the totals
    # from the actual arrays, retaining old entries for rejected source files.
    origins = {entry["origin"].replace("\\", "/"): entry for entry in report["papers"]}
    for kind, rows in bank.items():
        grouped = defaultdict(list)
        for row in rows:
            grouped[row["origin"].replace("\\", "/")].append(row)
        for origin, items in grouped.items():
            if origin not in origins:
                titles = list(dict.fromkeys(item["paperTitle"] for item in items))
                paper = titles[0] if len(titles) == 1 else items[0]["category"]
                new = {"paper": paper, "origin": items[0]["origin"], "found": {}, "sections": []}
                origins[origin] = new
                report["papers"].append(new)
            entry = origins[origin]
            if kind not in entry["found"]:
                entry["found"][kind] = len(items)
                if kind not in entry["sections"]:
                    entry["sections"].append(kind)
            elif items[0]["year"] in (2025, 2026) and items[0]["sourceType"] == "mock2":
                entry["found"][kind] = len(items)
    for folder in written_folders:
        written_report = folder / "written-report.json"
        if not written_report.is_file():
            continue
        for paper in json.loads(written_report.read_text(encoding="utf-8"))["papers"]:
            entry = origins.get(paper["origin"].replace("\\", "/"))
            if entry is None or entry["paper"] != paper["paper"]:
                continue
            for key in ("answerOrigin", "supplementary", "incomplete", "notes"):
                if paper.get(key):
                    entry[key] = paper[key]
                elif key in paper:
                    entry.pop(key, None)
    report["paperDocuments"] = len(report["papers"])
    report["byType"] = {kind: len(rows) for kind, rows in bank.items()}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def update_file(path, data, prior=None):
    """Write a complete new file only if its previous bytes are unchanged."""
    if prior == data:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        temp = Path(f.name)
        f.write(data)
    try:
        if prior is None:
            # Linking also prevents a concurrent asset creator being replaced.
            os.link(temp, path)
        else:
            if path.read_bytes() != prior:
                raise RuntimeError(f"Concurrent edit detected, run again: {path}")
            temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def merge(root, incoming, stage, apply=False):
    before = {path: (root / path).read_bytes() for path in (BANK, COVERAGE)}
    raw = before[BANK].decode("utf-8")
    if not raw.startswith(PREFIX) or not raw.rstrip().endswith("};"):
        raise ValueError("Unknown practice bank format; refusing to rewrite")
    bank = json.loads(raw.removeprefix(PREFIX).rstrip()[:-1])
    coverage = json.loads(before[COVERAGE].decode("utf-8"))
    existing, fingerprints, media = {}, {}, {}
    written_folders = set()
    additions, answers, duplicates, present = Counter(), Counter(), [], Counter()
    for kind, rows in bank.items():
        for row in rows:
            if row["id"] in existing:
                raise ValueError(f"Duplicate existing ID: {row['id']}")
            existing[row["id"]] = (kind, row)
            fingerprints[content_key(kind, row)] = row
    for folder, kind, row in incoming:
        if kind not in bank:
            raise ValueError(f"Unknown category {kind}")
        validate(kind, row)
        if kind not in ("listening", "speaking"):
            written_folders.add(folder)
        key = content_key(kind, row)
        old = existing.get(row["id"])
        if old:
            if old != (kind, row):
                raise ValueError(f"Same ID with different data: {row['id']} ({row['paperTitle']})")
            present[kind] += 1
        elif key in fingerprints:
            duplicates.append({"id": row["id"], "paper": row["paperTitle"], "existing": fingerprints[key]["id"]})
            continue
        else:
            existing[row["id"]] = (kind, row)
            fingerprints[key] = row
            bank[kind].append(row)
            additions[kind] += 1
            answers[kind] += answer_count(kind, row)
        for name in assets(row):
            source = folder / name
            data = source.read_bytes()
            if not data:
                raise ValueError(f"Empty staged material {source}")
            target = root / name
            prior = target.read_bytes() if target.exists() else media.get(name)
            if prior is not None and prior != data:
                raise ValueError(f"Different media with the same name: {name}")
            if prior is None:
                media[name] = data
    refresh_coverage(coverage, bank, sorted(written_folders))
    after = {BANK: (PREFIX + serialize(bank) + ";\n").encode("utf-8"),
             COVERAGE: (serialize(coverage, pretty=True) + "\n").encode("utf-8")}
    if apply:
        for path in before:
            if before[path] != after[path]:
                backup = stage / "backup" / digest(before[path])[:16] / path
                if not backup.exists():
                    update_file(backup, before[path])
        for name, data in media.items():
            update_file(root / name, data)
        # Never make the new exercise rows visible before their required files.
        for path in (BANK, COVERAGE):
            update_file(root / path, after[path], before[path])
    return {"applied": apply, "added": dict(additions), "answerSlots": dict(answers),
            "existing": dict(present), "contentDuplicates": duplicates, "newAssets": len(media),
            "totals": coverage["byType"], "bankSha256": digest(after[BANK])}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, help="English documents root, rebuild stage from originals")
    parser.add_argument("--stage", type=Path, required=True, help="Reviewed written/listening/speaking staging directory")
    parser.add_argument("--parts", choices=BUILDERS, nargs="+", default=list(BUILDERS))
    parser.add_argument("--apply", action="store_true", help="After validation, append rows to the local website")
    args = parser.parse_args()
    incoming = read_parts(args.stage, args.parts, args.source)
    report = merge(ROOT, incoming, args.stage, args.apply)
    suffix = "apply" if args.apply else "preview"
    report_file = args.stage / f"mock2-{suffix}.json"
    report_file.write_text(serialize(report, pretty=True) + "\n", encoding="utf-8", newline="\n")
    print(serialize(report, pretty=True))


if __name__ == "__main__":
    main()
