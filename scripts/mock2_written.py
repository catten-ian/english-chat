#!/usr/bin/env python3
"""Extract the written sections of the 2025/2026 Shanghai second mocks.

Consumes the paper and its paired answer edition, not a previously generated bank.
Returns a SHANGHAI_PRACTICE_BANK fragment to import-shanghai-mock2.py. No website
files are changed here. The per-paper report records supplementary sources and gaps.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import re
import runpy
from xml.etree import ElementTree as ET
import zipfile

HERE = Path(__file__).resolve().parent
BASE = runpy.run_path(str(HERE / "build-shanghai-practice-bank.py"))
SOURCE = BASE["SUMMARY"]["ROOT"]
KINDS = ("grammar", "eleven-ten", "cloze", "reading", "six-four", "summary", "translate", "writing")
EXPECTED = {k: 3 if k == "reading" else 4 if k == "translate" else 1 for k in KINDS}
JINSHAN_SHA = "d2e496bb39ff488ebc099d7793c7c09b883bea8ab79768926f9fdeee30cae37a"
WORDS = re.compile(r"[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*")
UNDERLINE = re.compile(r"\[\[exam-u:([^\[\]\n]+)\]\]")


def one(folder, pattern):
    candidates = [p for p in folder.rglob(pattern) if not p.name.startswith("~$")]
    if len(candidates) != 1:
        raise ValueError(f"{folder.name} / {pattern}: expected one file, found {len(candidates)}")
    return candidates[0]


def fixed(lines):
    # Section headings only: each is a misprint in one or both DOCX editions.
    fixes = {"Dircctions:": "Directions:", "Vrite an English composirion": "Write an English composition",
             "IIL.Summary Vriting": "III. Summary Writing", "IL Reading Comprehension": "II. Reading Comprehension"}
    return [next((s.replace(left, right) for left, right in fixes.items() if left in s), s) for s in lines]


def docx(path, images=None):
    return fixed(BASE["paragraphs"](path.read_bytes(), images))


def paper_files(folder, key):
    if key == "2026-金山":
        pdf = one(folder, "*.pdf")
        if hashlib.sha256(pdf.read_bytes()).hexdigest() != JINSHAN_SHA:
            raise ValueError("2026 金山扫描卷与已核对的原件不同")
        return pdf, pdf
    if key == "2026-徐汇":
        return one(folder, "*徐汇高三英语二模试卷.docx"), one(folder, "*徐汇区学习能力诊断卷*答案.docx")
    return one(folder, "*原卷版*.docx"), one(folder, "*解析版*.docx")


def read_paper(paper, keyfile, key, images):
    if key == "2026-金山":
        # PDF page 6, column graphic above "About this camp", retained as
        # printed. Keep the table and surrounding text searchable separately.
        name = "2aa819f4d26af532.png"
        image = (HERE.parent / "img/exam-assets" / name).read_bytes()
        if hashlib.sha256(image).hexdigest()[:16] != name.split(".")[0]:
            raise ValueError("金山第 6 页插图与原始裁图不符")
        images[name] = image
        lines = (HERE / "mock2-written/2026-jinshan.txt").read_text(encoding="utf-8").splitlines()
        pos = lines.index("参考答案")
        return lines[:pos], {}, lines[pos+1:]
    lines = docx(paper, images)
    keys = docx(keyfile)
    if key == "2026-徐汇":
        # Word's optional hyphen is invisible in plain text. The first group
        # contains exactly five keys directly before nos. 16–20.
        keys = [s.replace("15 KEBFC", "11-15 KEBFC") for s in keys]
        return lines, {}, keys
    if key == "2025-崇明":
        keys = [s.replace("16. Ε", "16. E").replace("17. Ι", "17. I") for s in keys]
    return lines, BASE["main_sections"](keys), []


def underlined_phrases(paper):
    """Read contiguous marked runs in the document rather than guessing from questions."""
    if paper.suffix.lower() != ".docx":
        return []
    with zipfile.ZipFile(paper) as doc:
        root = ET.fromstring(doc.read("word/document.xml"))
    w = BASE["WORD"]
    phrases = []
    for p in root.iter(w + "p"):
        current = ""
        for run in p.iter(w + "r"):
            u = run.find(w + "rPr/" + w + "u")
            value = "".join(n.text or "" for n in run.iter(w + "t"))
            if u is not None and u.get(w + "val") != "none":
                current += value
            elif value and current:
                phrases.append(current)
                current = ""
        if current:
            phrases.append(current)
    return sorted({BASE["clean"](s) for s in phrases if re.search(r"[a-zA-Z]{2,}", s)
                   and not re.search(r"__|https?://|www\.|@|\[|\]", s)}, key=lambda s: (-len(s), s))


def set_underlines(item, phrases):
    # Retain original printed text emphasis within the reading passage only.
    # Stems can refer to a marked phrase without quoting any of it.
    passage = item["passage"]
    for phrase in phrases:
        if len(phrase) < 3 or phrase not in passage:
            continue
        match = re.search(r"(?<![\w])" + re.escape(phrase) + r"(?![\w])", passage)
        if match and passage[:match.start()].rfind("[[exam-u:") <= passage[:match.start()].rfind("]]"):
            passage = passage[:match.start()] + "[[exam-u:" + phrase + "]]" + passage[match.end():]
    item["passage"] = passage


def corrections(key, sections):
    if key == "2025-普陀":
        # The first label is absent in the printed word bank. The other 10
        # options are explicitly marked B–K and the key includes A.
        eleven = sections["eleven-ten"]
        if eleven[0].startswith("advocating    B."):
            eleven[0] = "A. " + eleven[0]
        sections["six-four"] = [s.replace("A Air circulation", "A. Air circulation") for s in sections["six-four"]]
    if key == "2025-虹口":
        # "With 83 ___15___" contains one item, not a gap numbered 83.
        sections["eleven-ten"] = [s.replace("With 83 ___15___", "With «83» ___15___") for s in sections["eleven-ten"]]
    if key == "2025-黄浦":
        # A spaced initialism would otherwise parse as an extra choice A.
        sections["reading"] = [s.replace("A. I.", "A.I.") for s in sections["reading"]]
    if key == "2026-嘉定":
        # A comma after 'vitamin C' is not the label of a new option.
        sections["six-four"] = [s.replace("vitamin C,", "vitamin «C»,") for s in sections["six-four"]]
    if key == "2026-徐汇":
        # These nonbreaking hyphens are Word elements and not normal text.
        sections["reading"] = [s.replace("16pound", "16-pound").replace("roomtemperature", "room-temperature")
                               for s in sections["reading"]]


def objectives(key, meta, sections, answers, appendix, marks):
    obj = {k: sections[k] for k in KINDS[:5] if k in sections}
    keys = ["【答案】" + row for row in appendix if re.match(r"^\d+\s*[-.]", row)]
    if answers:
        for k in obj:
            for s in BASE["answer_blocks"](answers[k]):
                keys.append("【答案】" + s)
    for kind, item in BASE["exam_exercises"](obj, meta, keys):
        if kind == "reading":
            set_underlines(item, marks)
            format_reading(key, item)
        elif kind == "eleven-ten" and key == "2025-虹口":
            item["passage"] = item["passage"].replace("«83»", "83")
        elif kind == "six-four" and key == "2026-嘉定":
            item["options"] = [s.replace("«C»", "C") for s in item["options"]]
        yield kind, item


def format_reading(key, item):
    if key == "2025-浦东新区":
        item["passage"] = item["passage"].replace("\uf06c", "•").replace("\uf0b2", "▪")
    if item["readingType"] != "B":
        return
    rows = item["passage"].split("\n\n")
    if key == "2025-松江":
        start = rows.index("Step 1")
        labels = rows[start:start + 6]
        figures = rows[start + 6:start + 12]
        captions = rows[start + 12:start + 18]
        if (labels != [f"Step {i}" for i in range(1, 7)] or
                not all(BASE["IMAGE"].fullmatch(figure) for figure in figures) or
                not all(caption.startswith(label + ":") for label, caption in zip(labels, captions))):
            raise ValueError("2025 松江阅读 B 的六步图文顺序有变")
        rows[start:start + 18] = [line for trio in zip(labels, figures, captions) for line in trio]
    if key == "2026-黄浦":
        start = rows.index("Stage")
        end = next(i for i in range(start, len(rows)) if BASE["IMAGE"].fullmatch(rows[i]))
        # Adulthood has two paragraphs in its third cell; the other rows have one.
        if end - start != 19 or rows[start + 9] != "Adulthood":
            raise ValueError("2026 黄浦阅读 B 的原表结构有变")
        rows[start + 11:start + 13] = [" ".join(rows[start + 11:start + 13])]
        rows[start:end - 1] = [" | ".join(rows[i:i + 3]) for i in range(start, end - 1, 3)]
    if key == "2026-奉贤":
        start = rows.index("The list")
        if rows[start:start + 4] != ["The list", "of", "what", "you bought"]:
            raise ValueError("2026 奉贤阅读 B 的购物小票结构有变")
        rows[start:start + 4] = ["The list of what you bought"]
        rows = [re.sub(r" {2,}(?=£\s*\d)", "    ", row) for row in rows]
    item["passage"] = "\n\n".join(rows)


def clean_reference(text):
    text = re.sub(r"^(?:(?:范文|例文|参考答案|Sample answer|For reference|\(for reference\))\s*[:：]?\s*)+", "", text, flags=re.I)
    return re.sub(r"\s*[(（]\s*\d+\s*(?:words?|词)?\s*[)）]\s*$", "", text, flags=re.I).strip()


def summary(lines, section, refs, appendix, meta):
    rows = [s for s in BASE["question_text"](section)
            if not re.fullmatch(r"_+|(?:51|71)\.?|第\s*[IⅠⅡ]+\s*卷\s*\(共\s*40\s*分\)", s)]
    title = re.sub(r"^(?:51|71)\.\s*", "", rows[0])
    if len(WORDS.findall(title)) <= 15:
        rows.pop(0)
    else:
        title = meta["paperTitle"]
    passage = "\n\n".join(rows)
    if refs:
        ref = next(BASE["answer_blocks"](refs))
    else:
        i = next(i for i, s in enumerate(appendix) if s.startswith("51."))
        ref = appendix[i][3:].strip() or appendix[i + 1]
    variants = [clean_reference(s) for s in re.split(r"Version\s+\d+\s*[:：]?", ref) if s.strip()]
    if appendix and "徐汇" in meta["paperTitle"]:
        variants.append(appendix[i + 2])
    prompt = next(s for s in lines if re.search(r"Summarize.*60\s*words", s, re.I))
    prompt = re.sub(r"^.*?Directions:\s*", "", prompt, flags=re.I)
    return {"title": title, "passage": passage, "referenceSummary": variants[0],
            **({"referenceVariants": variants} if len(variants) > 1 else {}),
            "wordCount": len(WORDS.findall(passage)), "sourceLabel": meta["paperTitle"], "taskPrompt": prompt}


def writing(key, rows, refs, appendix):
    prompt = BASE["writing_prompt"](rows)
    if key == "2026-浦东新区":
        # The official task offers two alternatives. A line for a handwritten
        # answer separates them, which would otherwise truncate the second.
        prompt = "\n".join([re.sub(r"^.*?Directions:\s*", "", s) for s in rows if not re.fullmatch(r"_+", s)])
    prompt = prompt.replace("\uf06c", "•")
    if key == "2025-松江":
        rows = prompt.splitlines()
        start = next(i for i, row in enumerate(rows) if BASE["IMAGE"].fullmatch(row))
        figures, captions = rows[start:start + 5], rows[start + 5:start + 10]
        if not all(BASE["IMAGE"].fullmatch(figure) for figure in figures) or captions != [
                "Ne Zha", "Mulan", "The Little Prince", "Doraemon", "..."]:
            raise ValueError("2025 松江作文的角色图文顺序有变")
        rows[start:start + 10] = [line for pair in zip(figures, captions) for line in pair]
        prompt = "\n".join(rows)
    if appendix:
        i = next(i for i, line in enumerate(appendix) if "guided writing" in line.casefold())
        ref = "\n".join(line for line in appendix[i + 1:] if not line.startswith("56."))
    else:
        i = next(i for i, line in enumerate(refs) if "【答案】" in line)
        j = next((j for j in range(i+1, len(refs)) if refs[j].startswith("【")), len(refs))
        ref = "\n".join([refs[i].split("【答案】", 1)[-1]] + refs[i + 1:j]).strip()
    return {"prompt": prompt, "detail": "原卷写作任务", "reference": clean_reference(ref)}


def translations(rows, refs, appendix, meta):
    prompts = {}
    for s in rows:
        if (m := BASE["NUMBER"].match(s)) and re.search(r"[\u4e00-\u9fff]{3}", s):
            prompts[int(m[1])] = s[m.end():].removesuffix("(汉译英)").strip().replace("( the more", "(the more")
    if refs:
        refs = [s.replace("( the more", "(the more") for s in refs]
        for _, item in BASE["exam_exercises"]({"translate": refs}, meta):
            n = int(re.search(r"\d+", item["detail"])[0])
            item["prompt"] = prompts[n]
            yield "translate", item
    else:
        for n, text in prompts.items():
            yield "translate", {"prompt": text, "ref": BASE["writing_reference"](appendix, "Translation", n),
                                "detail": f"原卷第 {n} 题"}


def apply_supplementary_keys(key, docs, items, notes):
    grammar = next(item["questions"] for kind, item in items if kind == "grammar")
    if key == "2025-奉贤":
        original, answer = docs
        heading = next(i for i, line in enumerate(original) if "main point(s) of the" in line)
        summary_item = next(item for kind, item in items if kind == "summary")
        summary_item["taskPrompt"] = " ".join(original[heading:heading + 2]).split("Directions:", 1)[1].strip()
        start = answer.index("语法:") + 1
        end = answer.index("词汇:", start)
        grammar[8]["answer"] = BASE["answer_key"](["【答案】" + line for line in answer[start:end]], range(1, 11))[8]
        start = next(i for i, line in enumerate(answer) if line.startswith("Version 1:"))
        end = answer.index("翻译:", start)
        variants = [clean_reference(value) for value in re.split(r"Version\s+\d+\s*:", " ".join(answer[start:end])) if value.strip()]
        summary_item.update(referenceSummary=variants[0], referenceVariants=variants)
        notes.append("语法第 9 题和概要两篇范文采用另附试卷答案，概要指令采用另附原卷")
    if key == "2026-崇明":
        lines = docs[0]
        start = next(i for i, line in enumerate(lines) if line.startswith("1. was inspired"))
        answer = BASE["answer_key"](["【答案】" + line for line in lines[start:start + 2]], range(1, 11))[3]
        variants = answer.split("/")
        grammar[3]["answer"] = "/".join(word.replace("(l)", letter) for word in variants for letter in ("", "l"))
        notes.append("语法第 4 题按另附答案保留两种语法形式及各自英美拼写")
    if key == "2026-浦东新区":
        answer = docs[0]
        keys = ["【答案】" + line for line in answer if re.match(r"^\d+\s*[-.]", line)]
        grammar[1]["answer"] = BASE["answer_key"](keys, range(1, 11))[1]
        reading_a = next(item for kind, item in items if kind == "reading" and item["readingType"] == "A")
        letters = BASE["answer_key"](keys, range(36, 40), "ABCD")
        for q, letter in zip(reading_a["questions"], letters):
            q["answer"] = ord(letter) - 65
        notes.append("语法第 2 题按批阅指南收录 what/all。原始 Word 和 PDF 试卷第 38 题选项与解析版同序，答案采用批阅指南的 D，解析版为 A")
    if key == "2025-长宁":
        notes.append("已对照独立官答。语法第 7 题共享助动词，展开为 has inspired/has been inspiring")
    if key == "2025-浦东新区":
        notes.append("已对照另附教学资源卷文末答案，1–50 题与对应用版一致")
    if key == "2025-静安":
        grammar[3]["answer"] = "everything/nothing"
        notes.append("另附答案在文末版语法第 4 题为 nothing，解析版为 everything，保留两份本地答案。第 47–50 题另附卷为 FECA，解析版为 DFEA，采用有逐题解析的 DFEA。两份卷的选项顺序一致")


def paper_rows(folder, meta, source, images):
    key = f"{meta['year']}-{meta['paperTitle'].split(' · ')[1]}"
    paper, keyfile = paper_files(folder, key)
    origin = str(paper.relative_to(source))
    lines, answers, appendix = read_paper(paper, keyfile, key, images)
    sections = BASE["main_sections"](lines)
    corrections(key, sections)
    supplementary, notes, missing = [], [], {}
    if key == "2026-金山":
        notes.append("扫描卷按原图转写。第 40–50 题核对第 6–9 页，保留 B 篇插图及课程表，答案核对第 11 页。")
    if key == "2026-杨浦":
        missing["writing"] = "原卷版和解析版告示均止于 Current Activities，未提供方案 A、B 所需活动列表"
    if key == "2026-徐汇":
        notes.extend(["第 53 题指定 such，答案文件示例使用 so，保留原答案",
                      "11–15 题号在答案文件中显示为 15，后接五个答案和 16–20",
                      "语法第 8 题原 Word 与 PDF 均在 process 后、promised 前设空；按原卷保留位置和答案文件的 that/which",
                      "概要指令的 point(s. 同见于本地 Word 与 PDF 原卷，照录源文"])
    if key == "2026-浦东新区":
        notes.append("第 56 题保留甲乙二选一要求和两道原题，解析版只附甲题范文")
    if key == "2025-奉贤":
        file = one(folder, "*二模英语试卷.docx")
        rows = docx(file)
        supplementary.extend([file, one(folder, "*试卷答案.docx")])
        n = next(i for i, line in enumerate(rows) if line.startswith("54. 蛇年"))
        sections["translate"] = [s if not s.startswith("54.") else rows[n] for s in sections["translate"]]
        notes.append("54 题按另附原始试卷校正为“果敢”")
    if key == "2025-杨浦":
        file = one(folder, "*二模英语试卷.docx")
        sections["writing"] = BASE["main_sections"](docx(file, images))["writing"]
        supplementary.append(file)
        notes.append("作文时间表据另附教研原卷，第三项 5 月 21 日周三")
    answer_supplements = {"2026-崇明": "【答案】*.docx", "2026-浦东新区": "*批阅指南*.docx",
                          "2025-长宁": "*官答*.docx", "2025-浦东新区": "*答案在文末*.docx",
                          "2025-静安": "*答案在文末*.docx"}
    if pattern := answer_supplements.get(key):
        supplementary.append(one(folder, pattern))
    marks = underlined_phrases(paper)
    items = list(objectives(key, meta, sections, answers, appendix, marks))
    items.append(("summary", summary(lines, sections["summary"], answers.get("summary"), appendix, meta)))
    items.extend(translations(sections["translate"], answers.get("translate"), appendix, meta))
    if "writing" not in missing:
        items.append(("writing", writing(key, sections["writing"], answers.get("writing"), appendix)))
    apply_supplementary_keys(key, [docx(file) for file in supplementary], items, notes)
    nums = Counter(k for k, _ in items)
    expected = {**EXPECTED, **{k: 0 for k in missing}}
    if nums != Counter(expected):
        raise ValueError(f"{key}: unexpected counts {nums} (expected {expected})")
    report = {"paper": meta["paperTitle"], "origin": origin, "answerOrigin": str(keyfile.relative_to(source)),
              "supplementary": [str(file.relative_to(source)) for file in supplementary],
              "sections": list(sections), "found": dict(nums),
              "incomplete": {k: {"detected": EXPECTED[k], "imported": nums[k], "note": msg}
                             for k, msg in missing.items()}, "notes": notes}
    return origin, report, items


def exercise_id(kind, item):
    text = BASE["compact"](item.get("passage") or item.get("prompt") or "")
    text = UNDERLINE.sub(r"\1", text)
    return "sh-exam:" + kind + ":" + BASE["digest"](re.sub(r"[^\w]+", "", text.casefold()))


def build_written(source, output):
    source, output = Path(source), Path(output)
    output.mkdir(parents=True, exist_ok=True)
    root = source / "2012-2026年【英语二模】"
    bank, seen, reports, images = defaultdict(list), {}, [], {}
    for year in (2025, 2026):
        folders = [p for p in root.glob(f"{year}*/*") if p.is_dir()]
        if len(folders) != 16:
            raise ValueError(f"{year}: expected 16 paper folders under {root}")
        for folder in sorted(folders):
            meta = BASE["paper_metadata"](folder.name, "mock2", year)
            origin, report, rows = paper_rows(folder, meta, source, images)
            reports.append(report)
            for kind, item in rows:
                uid = exercise_id(kind, item)
                if uid in seen:
                    raise ValueError(f"duplicate {kind} in {origin} and {seen[uid]}")
                seen[uid] = origin
                suffix = f" · {item['readingType']} 篇" if kind == "reading" else ""
                title = item.get("title") or meta["paperTitle"] + suffix
                bank[kind].append({**meta, "id": uid, **item, "title": title, "origin": origin})
    for rows in bank.values():
        rows.sort(key=lambda item: (-item["year"], item["title"]))
    used = set(BASE["IMAGE"].findall(json.dumps(bank, ensure_ascii=False)))
    target = output / "img/exam-assets"
    target.mkdir(parents=True, exist_ok=True)
    for name in sorted(used):
        (target / name).write_bytes(images[name])
    report = {"paperDocuments": len(reports), "byType": {k: len(v) for k, v in bank.items()},
              "imageCount": len(used), "papers": reports}
    for name, payload in (("written.json", bank), ("written-report.json", report)):
        (output / name).write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
                                    encoding="utf-8", newline="\n")
    return dict(bank)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=SOURCE)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    catalog = build_written(args.source, args.output)
    print(json.dumps({kind: len(items) for kind, items in catalog.items()}, ensure_ascii=False))
