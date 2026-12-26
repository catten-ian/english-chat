#!/usr/bin/env python3
"""Extract the Shanghai 2025–26 second-mock listening papers from local DOCX/media.

Run alone with SOURCE (the English materials folder) and OUTPUT (staging folder),
or call build_listening from the shared importer. Never writes to source files.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import runpy
import subprocess
import tempfile
import zipfile
from collections import defaultdict
from io import BytesIO
from pathlib import Path
from xml.etree import ElementTree as ET

bank = runpy.run_path(str(Path(__file__).with_name("build-shanghai-practice-bank.py")))
compact, clean = bank["compact"], bank["clean"]
WORD = bank["WORD"]
BLOCKS = [(n, n) for n in range(1, 11)] + [(11, 13), (14, 16), (17, 20)]
COMBINED = {"徐汇", "闵行", "奉贤"}


def check(condition, message):
    if not condition:
        raise ValueError(message)


def find_one(paths, pattern):
    found = [p for p in paths if re.search(pattern, p.name, re.I)]
    check(len(found) == 1, f"{pattern}: expected one file, found {found}")
    return found[0]


def listening_lines(path):
    lines = bank["paragraphs"](path.read_bytes())
    start = next(i for i, line in enumerate(lines) if re.fullmatch(
        r"I\.\s*Listening Comprehension", line, re.I))
    end = next((i for i in range(start + 1, len(lines)) if re.match(
        r"^(?:II\.\s*(?:Grammar|Speaking)|听说测试)", lines[i])), len(lines))
    return [compact(line) for line in lines[start:end] if not line.isdigit()]


def choices(rows):
    """Join the two-column and one-option-per-line layouts without losing punctuation."""
    text = "\n".join(rows)
    text = re.sub(r"(?m)^\d+\.\s*(?=A\.)", "", text)
    # Some rows have 'D The ...' or 'A Buy ...' without a period at line start.
    found = list(re.finditer(r"(?m)(?<!\S)([A-D])(?:\.|(?<=^[A-D])(?= ))[ \t]*", text))
    check("".join(m[1] for m in found) == "ABCD", f"Incomplete options: {text}")
    result = [compact(text[m.end():n.start() if n else None])
              for m, n in zip(found, [*found[1:], None])]
    check(all(result) and len(set(result)) == 4, f"Bad options: {result}")
    return result


def paper_options(lines, start_at):
    """Read only the printed options, using the document numbers, including Huangpu 57–76."""
    slots = defaultdict(list)
    current = 0
    for line in lines:
        if re.match(r"^(?:听下面|Section |Directions:|Questions )", line):
            continue
        numbered = re.match(r"^(\d+)\.\s*(.*)", line)
        if numbered:
            number = int(numbered[1])
            check(number == start_at + len(slots), f"Unexpected printed question {line}")
            current = number
            line = numbered[2]
            if "此处可播放" in line:
                continue
        if current and line:
            slots[current].append(line)
    return [choices(slots[n]) for n in range(start_at, start_at + 20)]


def red_answers(path, options):
    """Fengxian and Minhang mark correct text in red, without an answer-key table."""
    with zipfile.ZipFile(BytesIO(path.read_bytes())) as doc:
        root = ET.fromstring(doc.read("word/document.xml"))
    keys = []
    for paragraph in root.iter(WORD + "p"):
        raw, red = [], []
        for run in paragraph.iter(WORD + "r"):
            text = "".join(t.text or "" for t in run.iter(WORD + "t"))
            raw.append(text)
            color = run.find(WORD + "rPr/" + WORD + "color")
            if color is not None and color.get(WORD + "val", "").lower() == "ff0000":
                red.append(text)
        line = compact(clean("".join(raw)))
        if re.match(r"^II\.\s*Speaking", line):
            break
        if not red or not re.match(r"^(?:\d+\.\s*)?[A-D]\.", line):
            continue
        answer = re.sub(r"^[A-D]\.\s*", "", compact(clean("".join(red))))
        check(answer in options[len(keys)], f"Unmatched red answer {answer}")
        keys.append(options[len(keys)].index(answer))
    return keys


def join_spoken(lines):
    # Rejoin hard-wrapped lines in converted Word documents. Retain actual speaker changes.
    text = compact(" ".join(lines))
    return re.sub(r"\s+(?=[MW]:\s)", "\n", text)


def attach_script(dialogues, passages):
    """Canonical structure understood by listeningReportMaterial. Do not include choices."""
    check(len(dialogues) == 10 and len(passages) == 3, "Incomplete audio script")
    parts = ["Section A"]
    speech = []
    prompts = []
    for n, (dialog, prompt) in enumerate(dialogues, 1):
        check(len(re.findall(r"(?m)^[MW]:", dialog)) >= 2, f"Incomplete dialogue {n}")
        parts.append(f"{n}. {dialog}\nQ: {prompt}")
        speech.append(re.sub(r"(?m)^[MW]:\s*", "", dialog) + "\nQuestion. " + prompt)
        prompts.append(prompt)
    parts.append("Section B")
    for (a, b), (header, passage, questions) in zip(BLOCKS[10:], passages):
        check(len(passage) > 400 and len(questions) == b - a + 1, f"Incomplete passage {a}–{b}")
        if not header:
            # The annotated editions omit section headings between passages.
            header = f"Questions {a} through {b} " + ("(conversation)" if a == 17 else "(passage)")
        qs = "\n".join(f"{i}. {q}" for i, q in enumerate(questions, a))
        parts.append(f"{header}\n{passage}\nQuestions:\n{qs}")
        speech.append(re.sub(r"(?m)^[MW]:\s*", "", passage) + "\nQuestions.\n" + qs)
        prompts.extend(questions)
    script = "\n\n".join(parts)
    check(all(q.endswith("?") for q in prompts), f"Invalid spoken question: {prompts}")
    check(not re.search(r"【|答案|解析|原文】|\[\[|\([ABCD]\)|(?m:^[A-D]\. )", script),
          "Unspoken text in audio script")
    return script, speech, prompts


def from_annotations(question_path, answer_path, start_at):
    """Baoshan, Songjiang and Huangpu provide original/annotated pairs."""
    options = paper_options(listening_lines(question_path), start_at)
    rows = listening_lines(answer_path)
    answer_rows = [i for i, row in enumerate(rows) if row.startswith("【答案】")]
    check(len(answer_rows) == 13, f"Expected 13 answer groups in {answer_path}")
    keys, dialogs, passages = [], [], []
    for i, (a, b) in enumerate(BLOCKS):
        first = a + start_at - 1
        answer = answer_rows[i]
        begin = next(j for j in range(answer - 1, -1, -1) if rows[j].startswith(f"{first}."))
        option_rows = [r for r in rows[begin:answer] if "此处可播放" not in r]
        for n in range(a, b + 1):
            if n <= 10:
                selected = option_rows
                key = rows[answer].removeprefix("【答案】")
            else:
                number = n + start_at - 1
                ix = next(j for j, row in enumerate(option_rows) if row.startswith(f"{number}."))
                end = next((j for j, row in enumerate(option_rows) if row.startswith(f"{number + 1}.")),
                           len(option_rows))
                selected = option_rows[ix:end]
                key = re.search(rf"(?<!\d){number}\.\s*([A-D])\b", rows[answer])[1]
            checked = choices(selected)
            # The paired editions differ slightly in punctuation on a few option markers.
            check(checked == options[n - 1], f"{answer_path.name} option mismatch {n}: {checked} vs {options[n - 1]}")
            keys.append("ABCD".index(key))
        source = next(j for j in range(answer + 1, len(rows)) if "原文】" in rows[j])
        if a <= 10:
            end = next(j for j in range(source, len(rows)) if rows[j].startswith("Q:"))
            dialogs.append((join_spoken(rows[source:end]).split("原文】", 1)[1], rows[end][2:].strip()))
        else:
            end = next(j for j in range(source, len(rows)) if rows[j].rstrip(":") == "Questions")
            transcript = "\n".join(rows[source:end]).split("原文】", 1)[1]
            qs = [re.fullmatch(rf"{n}\.\s*(.+)", rows[end + n - a + 1])[1] for n in range(a, b + 1)]
            passages.append(("", transcript, qs))
    return options, keys, attach_script(dialogs, passages)


def from_transcript(district, question_path, answer_path):
    """Paired text/choices or interleaved teacher script with keys or highlighted options."""
    rows = listening_lines(answer_path)
    paired = district == "杨浦"
    if paired:
        options = paper_options(listening_lines(question_path), 1)
        keys = ["ABCD".index(m[1]) for line in rows if (m := re.search(r"\(([A-D])\)$", line))]
        rows = [re.sub(r"\s*\([A-D]\)$", "", line) for line in rows]
    else:
        options = []
        keys = ["ABCD".index(ch) for line in rows if "答案:" in line for ch in line.split("答案:")[1] if ch in "ABCD"]
        rows = [line.split("答案:")[0].strip() for line in rows if not line.startswith("答案:")]
    dialogs, passages = [], []
    starts = [i for i, r in enumerate(rows) if re.match(r"^\d+\.\s*[MW]:", r)]
    check(len(starts) == 10, f"Missing short conversation: {answer_path.name}")
    starts.append(rows.index("Section B"))
    for n, (begin, end) in enumerate(zip(starts, starts[1:]), 1):
        q = next(i for i in range(begin, end) if rows[i].startswith("Q:"))
        check(rows[begin].startswith(f"{n}."), f"Wrong conversation number {n}")
        dialogs.append((join_spoken(rows[begin:q]).split(".", 1)[1].strip(), rows[q][2:].strip()))
        if not paired:
            options.append(choices(rows[q + 1:end]))
    starts = [i for i, r in enumerate(rows) if re.match(r"^Questions \d+ through ", r)] + [len(rows)]
    check(len(starts) == 4, f"Missing passages: {answer_path.name}")
    for (a, b), begin, end in zip(BLOCKS[10:], starts, starts[1:]):
        header = rows[begin]
        begin += 1
        if "seconds" in header and not header.endswith("screen."):
            header += " " + rows[begin]
            begin += 1
        check(header.startswith(f"Questions {a} through {b} "), f"Passage number mismatch: {header}")
        stem = lambda n, r: r.startswith(f"{n}.") and not re.match(r"^\d+\.\s*A\.", r)
        qstarts = [next(i for i in range(begin, end) if stem(n, rows[i])) for n in range(a, b + 1)] + [end]
        transcript = [line for line in rows[begin:qstarts[0]]
                      if line not in {"Questions", "Questions:", "Now listen again."}]
        if district in {"闵行", "奉贤"}:
            body = join_spoken(transcript)
        else:
            body = "\n".join(transcript)
        qs = []
        for start, stop in zip(qstarts, qstarts[1:]):
            choice = stop if paired else next(i for i in range(start + 1, stop)
                                              if re.match(r"^(?:\d+\.\s*)?A\.", rows[i]))
            qs.append(compact(" ".join(rows[start:choice]).split(".", 1)[1]))
            if not paired:
                options.append(choices(rows[choice:stop]))
        passages.append((header, body, qs))
    if district in {"闵行", "奉贤"}:
        keys = red_answers(answer_path, options)
    return options, keys, attach_script(dialogs, passages)


# The local folder also contains alternate MP4s of Huangpu and Baoshan. The
# standalone MP3s decode cleanly. Fingerprints prevent applying a timing map to
# another recording or silently shipping a different district's attachment.
RECORDINGS = {
    "徐汇": ("a30c23f8c3d2f31f", 1339),
    "奉贤": ("2c3dfc79bfd4242a", 923),
    "黄浦": ("ed3dd46cd8c59175", 967),
    "松江": ("9d7d8bae1f35bf85", 1028),
    "宝山": ("d4a78204b42faaf7", 945),
    "杨浦": ("e6cf6f91bfb3330d", 987),
}
XUHUI_RANGE = (61.8, 1400.8)  # opening through Q20, not the sound check, review or oral test


def xuhui_cues():
    """Measured on the source video; express every interval on the exported MP3 clock."""
    def clip(start, stop):
        return [round(t - XUHUI_RANGE[0], 2) for t in (start, stop)]

    intro_end = 68.8
    blocks = [
        {"title": "I-Section A", "from": 0, "to": 10, "preview": 100,
         "intro": clip(intro_end, 105.9),
         "questions": [clip(a, b) for a, b in (
             (205.8, 229.1), (236.8, 258), (265.65, 289.9), (297.6, 319),
             (326.75, 349.1), (359, 380.6), (388.3, 411.8), (419.6, 441.65),
             (449.4, 470.6), (478.25, 505.3))]},
        {"title": "I-Section B", "from": 10, "to": 13, "preview": 30,
         "intro": clip(513.4, 548.8), "passage": clip(578.8, 779.55),
         "questions": [clip(779.55, 787.7), clip(795.3, 802), clip(809.65, 816.25)]},
        {"title": "I-Section B", "from": 13, "to": 16, "preview": 30,
         "intro": clip(823.4, 833.1), "passage": clip(863.2, 1081.3),
         "questions": [clip(1081.3, 1090), clip(1097.6, 1104.5), clip(1112.15, 1118.65)]},
        {"title": "I-Section B", "from": 16, "to": 20, "preview": 40,
         "intro": clip(1125.95, 1135.7), "passage": clip(1176, 1353.3),
         "questions": [clip(1353.3, 1361.3), clip(1369, 1375.2),
                       clip(1382.9, 1387.9), clip(1395.5, 1400.45)]}
    ]
    return {"openingEnd": round(intro_end - XUHUI_RANGE[0], 2), "blocks": blocks}


def build_audio(path, target, district):
    digest, duration = RECORDINGS[district]
    check(hashlib.sha256(path.read_bytes()).hexdigest()[:16] == digest,
          f"Unverified recording, check source and timings: {path}")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent, prefix="audio-") as scratch:
        temp = Path(scratch) / "out.mp3"
        # Match build-shanghai-practice-bank.py's audio format. Keep all successfully
        # decoded original samples; do not invent missing sound or use text-to-speech.
        command = ["ffmpeg", "-nostdin", "-v", "error", "-i", str(path), "-vn", "-map_metadata", "-1"]
        if district == "徐汇":
            command += ["-af", f"atrim=start={XUHUI_RANGE[0]}:end={XUHUI_RANGE[1]},asetpts=PTS-STARTPTS"]
        command += ["-ac", "1", "-ar", "24000", "-c:a", "libmp3lame", "-b:a", "40k", str(temp)]
        result = subprocess.run(command, check=True, capture_output=True)
        warnings = result.stderr.count(b"Error while decoding")
        if result.stderr:
            check(district == "松江" and 0 < warnings <= 6, f"Unexpected decode error: {result.stderr[:160]}")
        seconds = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
                        "format=duration", "-of", "csv=p=0", str(temp)]))
        check(abs(seconds - duration) < 1, f"Unexpected exported duration: {path} ({seconds})")
        subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(temp), "-f", "null", "-"], check=True)
        temp.replace(target)
    return {"sourceSha256Prefix": digest, "durationSeconds": round(seconds, 3),
            "sourceDecodeWarnings": warnings}


def key_order(row, paper_digest, number):
    """Permute answer-first teacher copies once, retaining a reversible printed order."""
    perm = sorted(range(4), key=lambda i: bank["digest"](f"{paper_digest}:{number}:{i}"))
    row["sourceOrder"] = "".join("ABCD"[i] for i in perm)
    row["options"] = [row["options"][i] for i in perm]
    row["answer"] = perm.index(row["answer"])


def parse_paper(folder, meta, source, output):
    district = meta["paperTitle"].split(" · ")[-1]
    documents = list(folder.rglob("*.docx"))
    media = [p for p in folder.rglob("*") if p.suffix.lower() in {".mp3", ".mp4", ".m4a", ".wav"}]
    start_at = 57 if district == "黄浦" else 1
    if district in COMBINED:
        questions = answers = find_one(documents, "听说")
        options, keys, parsed = from_transcript(district, questions, answers)
        key_source = "DOCX 红字标答" if district != "徐汇" else "DOCX 分题及分组标答"
    elif district == "杨浦":
        questions = find_one(documents, r"听力部分\.docx$")
        answers = find_one(documents, r"听力部分答案\.docx$")
        options, keys, parsed = from_transcript(district, questions, answers)
        key_source = "独立答案卷逐题标答"
    else:
        questions = find_one(documents, "原卷版")
        answers = find_one(documents, "解析版")
        options, keys, parsed = from_annotations(questions, answers, start_at)
        key_source = "解析卷逐题标答，选项与原卷逐项比对"
    script, speech, prompts = parsed
    check(len(keys) == len(options) == len(prompts) == 20, f"Incomplete key: {folder}")
    check(all(0 <= k < 4 for k in keys), f"Invalid key: {folder}")
    if district == "黄浦":
        # Printed PDF, p. 14: independent check on the renumbered DOCX.
        check("".join("ABCD"[i] for i in keys) == "AADCACBDCCDDAACBAABA", "PDF and DOCX disagree")
        key_source += "，与 PDF 第 14 页答案复核"
    original = " ".join(option for group in options for option in group)
    digest = bank["digest"](re.sub(r"[^\w]+", "", original.casefold()))
    rows = [{"section": "A" if i < 10 else "B", "question": "", "options": group, "answer": keys[i],
             "points": 1 if i < 10 else 1.5, "sourceNumber": start_at + i}
            for i, group in enumerate(options)]
    # The spoken question remains in the transcript, hidden until submission, including in 44-beta-paper.
    relative = lambda p: str(p.relative_to(source))
    result = {**meta, "id": "sh-exam:listening:" + digest,
              "title": meta["paperTitle"], "origin": relative(questions),
              "format": "shanghai-gaokao-listening-original", "detail": "20 题 / 25 分",
              "questions": rows, "script": script, "hasRecording": bool(media)}
    audit = {"paper": meta["paperTitle"], "id": result["id"], "questions": relative(questions),
             "answers": relative(answers), "keySource": key_source,
             "sourceKey": "".join("ABCD"[n] for n in keys),
             "sourceNumbers": [start_at, start_at + 19], "transcriptCharacters": len(script)}
    if keys == [0] * 20:
        for n, row in enumerate(rows, 1):
            key_order(row, digest, n)
        result["optionOrder"] = "permuted"
        result["detail"] += " · 原卷选项已重排"
        audit["displayOrder"] = "固定重排。各题 sourceOrder 表示显示选项对应的原卷字母，按字母排序可还原。"
    audit["displayKey"] = "".join("ABCD"[r["answer"]] for r in rows)
    if media:
        use = find_one(media, r"\.mp3$" if any(p.suffix.lower() == ".mp3" for p in media) else r"\.mp4$")
        result["audioFile"] = f"img/listening/exams/{digest}.mp3"
        audit.update(build_audio(use, output / result["audioFile"], district))
        audit["recording"] = relative(use)
        audit["alternateRecordings"] = [relative(p) for p in media if p != use]
        if district == "徐汇":
            check(digest == "55413588526b19d9", "Different question set, check original timing map")
            result["cues"] = xuhui_cues()
            audit["clipSeconds"] = list(XUHUI_RANGE)
        if district == "松江":
            audit["note"] = "原 MP4 有少量损坏的 AAC 帧，保留可解码的原声，末题在录音中。"
            result["audioNote"] = "原录音局部有短暂断音"
    else:
        check(district == "闵行", f"Missing original audio: {folder}")
        result.update({"practiceOnly": True, "synthesisSegments": speech})
        result["detail"] += " · 原稿合成朗读"
        audit["note"] = "原卷无录音。仅专项练习可点选题组，按原文合成朗读，不进入全真与整卷。"
    return result, audit


def build_listening(source: Path, output: Path) -> list[dict]:
    source, output = Path(source), Path(output)
    output.mkdir(exist_ok=True, parents=True)
    root = source / "2012-2026年【英语二模】"
    papers, audit, skipped = [], [], []
    for year in (2026, 2025):
        scope = find_one([p for p in root.iterdir() if p.is_dir()], rf"^{year}")
        folders = sorted(p for p in scope.iterdir() if p.is_dir())
        check(len(folders) == 16, f"Expected 16 district folders: {scope}")
        for folder in folders:
            meta = bank["paper_metadata"](folder.name, "mock2", year)
            has_listening = any(re.search(r"听说|听力", p.name) or p.suffix.lower() in {".mp4", ".mp3"}
                                for p in folder.rglob("*") if p.is_file())
            if not has_listening:
                skipped.append(meta["paperTitle"])
                continue
            row, review = parse_paper(folder, meta, source, output)
            papers.append(row)
            audit.append(review)
    check(len({paper["id"] for paper in papers}) == len(papers), "Duplicate listening papers")
    check(len(papers) == 7, "Local collection changed; recheck district coverage before importing")
    papers.sort(key=lambda row: (-row["year"], row["title"]))
    report = {
        "papers": audit, "missingListening": skipped,
        "sharedQuestion": "2025 宝山和松江第 2 题对话与选项相同，两个配套录音均有该题，保留整卷题号。"
    }
    for filename, data in [("listening.json", papers), ("listening-report.json", report)]:
        (output / filename).write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    return papers


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    result = build_listening(args.source, args.output)
    print(f"{len(result)} papers, {sum(len(r['questions']) for r in result)} questions")
