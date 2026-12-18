#!/usr/bin/env python3
"""Import Shanghai exam exercises from local papers, with per-paper coverage."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import posixpath
import re
import runpy
import shutil
import subprocess
import tempfile
import unicodedata
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from xml.etree import ElementTree as ET

SUMMARY = runpy.run_path(str(Path(__file__).with_name("build-summary-bank.py")))
PROJECT = Path(__file__).resolve().parents[1]
ANSWER = re.compile(r"【[^】]{0,10}答案[^】]*】|(?:^\s*|⏩\s*)(?:(?:参考|听力)?答案)\s*[：:]")
STOP = re.compile(r"【(?:解析|详解|导语|导读|分析|原文|听力原文|备注)】|^解析[：:]")
NUMBER = re.compile(r"(?m)^\s*\(?(\d{1,2})(?:\)\s*|\s*[.．、]\s*|\s+)(?=\S|$)")
OPTION = re.compile(r"(?<![A-Za-z])([A-K])[ \t]*[.．、,](?![A-Z]\.)[ \t\n]*(?=\S)|(?m:^([A-K])(?:[ \t]+|\n+)(?=\S))")
SECTION = re.compile(r"^\s*(?:[IVX]+\s*[.．、]?\s*)?(?:Section\s+[ABC]\b|(?:Reading Comprehension|Grammar and Vocabulary|Listening Comprehension|Summary Writing|Guided Writing|Translation)\b)", re.I)
GAP = re.compile(r"_{2,}\s*(\d{1,2})\s*_{2,}|[\[(]\s*(\d{1,2}|2[lI])\s*[\])]\s*_{2,}| {2,}(\d{1,2}) {2,}|(?<!\d)(\d{2})\s*_{3,}|_{3,}\s*(\d{2})(?!\d)")
UNDERSCORE = re.compile(r"_{3,}")
DISTRICTS = "浦东新区|浦东|黄浦|黄埔|卢湾|徐汇|长宁|静安|普陀|虹口|杨浦|闵行|宝山|嘉定|金山|松江|青浦|奉贤|崇明"
KIND_LABELS = {"mock1": "一模", "mock2": "二模", "mock3": "三模", "gaokao": "高考", "spring-gaokao": "高考"}
IMAGE = re.compile(r"\[\[exam-image:([a-f0-9]{16}\.(?:png|jpe?g|webp|gif))\]\]")
TABLE_PREFIX = "[[exam-table:"
WRITING_DIRECTIONS = re.compile(r"write (?:an English|a) composition\b", re.I)
WRITING_END = re.compile(r"^【(?:解答|例文|范文)|^(?:参考(?:答案|范文)|答案要点|第\s*[IⅠ1]\s*卷)|"
                         r"^(?:上海英语英语参考|20\d{2}年.{0,20}参考答案)|^[二〇○零一]{4}年全国")
WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def clean(text):
    text = unicodedata.normalize("NFKC", text).replace("\u200b", "").replace("\ufeff", "")
    return text.strip()


def compact(text):
    return re.sub(r"\s+", " ", text).strip()


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def word_list_labels(doc):
    if "word/numbering.xml" not in doc.namelist():
        return {}
    root = ET.fromstring(doc.read("word/numbering.xml"))

    def value(element, child, default=None):
        node = element.find(WORD + child)
        return node.get(WORD + "val", default) if node is not None else default

    abstracts = {item.get(WORD + "abstractNumId"): {level.get(WORD + "ilvl"): level
                 for level in item.findall(WORD + "lvl")} for item in root.findall(WORD + "abstractNum")}
    labels = {}
    for number in root.findall(WORD + "num"):
        overrides = {item.get(WORD + "ilvl"): item for item in number.findall(WORD + "lvlOverride")}
        for index, level in abstracts.get(value(number, "abstractNumId"), {}).items():
            override = overrides.get(index)
            first = None
            if override is not None:
                first = value(override, "startOverride")
                if (replacement := override.find(WORD + "lvl")) is not None:
                    level = replacement
            format_name, template = value(level, "numFmt"), value(level, "lvlText", "")
            if format_name in ("decimal", "upperLetter") and re.fullmatch(r"\(?%[1-9][.、)]?", template):
                labels[number.get(WORD + "numId"), index] = (format_name, template, int(first or value(level, "start", "1")))
    return labels


def paragraphs(data, images=None):
    # Preserve image positions and the separators used to lay out exam options.
    with zipfile.ZipFile(io.BytesIO(data)) as doc:
        root = ET.fromstring(doc.read("word/document.xml"))
        labels = word_list_labels(doc)
        paths = {}
        if images is not None and "word/_rels/document.xml.rels" in doc.namelist():
            rels = ET.fromstring(doc.read("word/_rels/document.xml.rels"))
            for rel in rels:
                target = rel.get("Target", "")
                if not rel.get("Type", "").endswith("/image") or rel.get("TargetMode") == "External":
                    continue
                entry = target.lstrip("/") if target.startswith("/") else posixpath.normpath(posixpath.join("word", target))
                ext = Path(entry).suffix.lower()
                if entry not in doc.namelist() or ext not in (".png", ".jpg", ".jpeg", ".webp", ".gif"):
                    continue
                content = doc.read(entry)
                name = hashlib.sha256(content).hexdigest()[:16] + ext
                images[name] = content
                paths[rel.get("Id")] = name
    lines, counters = [], {}
    paragraph_rows = {}
    for p in root.iter(WORD + "p"):
        chunks = []
        for node in p.iter():
            if node.tag == WORD + "t":
                chunks.append(node.text or "")
            elif node.tag == WORD + "tab":
                chunks.append("    ")
            elif node.tag == WORD + "br":
                chunks.append("\n")
            elif node.tag.endswith(("}blip", "}imagedata")):
                source = node.get(REL + "embed") or node.get(REL + "id")
                if source in paths:
                    chunks.append("\n[[exam-image:" + paths[source] + "]]\n")
        rows = [value for row in "".join(chunks).split("\n") if (value := clean(row))]
        num = p.find(f"{WORD}pPr/{WORD}numPr/{WORD}numId")
        level = p.find(f"{WORD}pPr/{WORD}numPr/{WORD}ilvl")
        if rows and num is not None:
            key = num.get(WORD + "val"), level.get(WORD + "val", "0") if level is not None else "0"
            if key in labels:
                format_name, template, first = labels[key]
                index = counters.get(key, first)
                counters[key] = index + 1
                if format_name == "decimal" and NUMBER.match(rows[0]) is None:
                    rows[0] = re.sub(r"%[1-9]", str(index), template) + " " + rows[0]
                elif format_name == "upperLetter" and 1 <= index <= 11 and not re.match(r"^[A-K][.、]", rows[0]):
                    rows[0] = chr(64 + index) + ". " + rows[0]
        paragraph_rows[p] = rows

    def plain_rows(node):
        # Nested textboxes are already included in their enclosing paragraph.
        if node.tag == WORD + "p":
            yield from paragraph_rows[node]
        else:
            for child in node:
                yield from plain_rows(child)

    writing = False
    for block in root.find(WORD + "body"):
        if block.tag == WORD + "tbl" and writing:
            table = [[" ".join(plain_rows(cell)) for cell in row.findall(WORD + "tc")]
                     for row in block.findall(WORD + "tr")]
            if table and all(len(row) > 1 for row in table):
                lines.append(TABLE_PREFIX + json.dumps(table, ensure_ascii=False, separators=(",", ":")) + "]]")
                continue
        rows = list(plain_rows(block))
        writing = writing or any(WRITING_DIRECTIONS.search(row) for row in rows)
        lines.extend(rows)
    return lines


def paper_metadata(name, kind=None, year=None):
    years = re.findall(r"(?:19|20)\d{2}", name)
    if not years and not year:
        return None
    year = year or int(years[-1])
    district = re.search(DISTRICTS, name)
    if not kind:
        if "上海" not in name:
            return None
        kind = next(("mock" + str(index) for index, term in enumerate(("一模", "二模", "三模"), 1) if term in name), None)
        if not kind:
            kind = "spring-gaokao" if re.search("春考|春季", name) else "gaokao" if re.search("高考|秋考|秋季|真题", name) else None
    if kind not in KIND_LABELS:
        return None
    if kind.startswith("mock"):
        category = f"{year} {KIND_LABELS[kind]}"
        district_name = district.group() if district else ""
        district_name = {"黄埔": "黄浦", "浦东": "浦东新区"}.get(district_name, district_name)
        school = f" · {district_name}" if district_name else ""
        title = category + school
    else:
        start = year // 5 * 5
        category = f"上海高考 {start}–{start + 4}"
        title = f"{year} 上海{'春考' if kind == 'spring-gaokao' else '秋考'}"
    return {"year": year, "sourceType": kind, "category": category, "paperTitle": title}


def main_sections(lines):
    markers = []
    for index, line in enumerate(lines):
        if not re.search(r"Directions?\s*:", line, re.I):
            continue
        end = index
        if re.fullmatch(r"Directions?\s*:", line, re.I) and index + 1 < len(lines):
            end += 1
            line += " " + lines[end]
        rules = (
            ("grammar", r"grammatically correct|proper form of the given word|appropriate word"),
            ("eleven-ten", r"(?:words? in|words? chosen from|words? given in) the box|one word more|one more word than"),
            ("cloze", r"best fits the context|four words or phrases"),
            ("reading", r"following (?:three |four )?passages\b.*(?:questions|followed)|according to the information given in the passage"),
            ("six-four", r"proper sentence.*box|sentences in the box|two (?:more )?sentences (?:more )?than"),
            ("summary", r"summariz[ez].*\b60\s*words"),
            ("translate", r"translate the following sentences"),
            ("writing", r"write an English composition|write a composition in"),
        )
        kind = next((kind for kind, rule in rules if re.search(rule, line, re.I)), None)
        if kind and not any(old == kind for _, _, old in markers):
            markers.append((index, end, kind))
    return {kind: lines[(index if kind == "writing" else end + 1):markers[pos + 1][0] if pos + 1 < len(markers) else len(lines)]
            for pos, (index, end, kind) in enumerate(markers)}


def question_text(lines):
    result = []
    for line in lines:
        if ANSWER.search(line) or STOP.search(line) or SECTION.search(line):
            break
        result.append(line)
    return result


def writing_prompt(lines):
    prompt = []
    for line in lines:
        if (ANSWER.search(line) or SECTION.search(line) or UNDERSCORE.search(line) or STOP.search(line)
                or WRITING_END.search(line) or re.search(r"^解题思路", line)):
            break
        direction = WRITING_DIRECTIONS.search(line)
        if direction:
            # Some papers put the Chinese prompt on the same line as Directions.
            parts = re.split(r"\s+(?=[\u4e00-\u9fff])", line[direction.start():], maxsplit=1)
            prompt.extend(parts)
        elif re.fullmatch(r"(?:Directions?\s*:|(?:given )?below(?: in Chinese)?[.]?)", line, re.I):
            if prompt and line.lower().startswith(("given", "below")):
                prompt[-1] += " " + line
        elif (re.match(r"^Dear (?:Li Hong|Sir/Madam)[,:]|^To whom it may concern:", line, re.I)
              and prompt and re.match(r"^\s*[(（]?\d[.、)）]", prompt[-1])):
            break
        elif not (prompt and len(line) > 80 and line == prompt[-1]):
            prompt.append(line)
    return "\n".join(prompt)


def answer_blocks(lines):
    for i, line in enumerate(lines):
        match = ANSWER.search(line)
        if not match:
            continue
        result = [line[match.end():].strip()]
        for next_line in lines[i + 1:i + 12]:
            if (ANSWER.search(next_line) or STOP.search(next_line) or SECTION.search(next_line)
                    or re.search(r"^【|^\s*\d{1,2}\s*[.、]\s*[\u4e00-\u9fff]|^解题思路", next_line)):
                break
            result.append(next_line)
        yield " ".join(filter(None, result))


def answer_key(lines, expected, alphabet=None):
    values = {}
    for block in answer_blocks(lines):
        if alphabet:
            ranges = re.compile(r"\(?(\d{1,2})\)?\s*[-~–—\x60]\s*\(?(\d{1,2})\)?\s*[.、:]?\s*([A-K](?:[ ,]*[A-K])*)", re.I)
            for match in ranges.finditer(block):
                low, high = int(match[1]), int(match[2])
                letters = re.findall(r"[A-K]", match[3].upper())
                if len(letters) == high - low + 1 and all(letter in alphabet for letter in letters):
                    values.update(zip(range(low, high + 1), letters))
            for match in re.finditer(r"(?<!\d)(\d{1,2})\s*(?:[.、:)]\s*|\s+)([A-K])(?![A-Za-z])", block):
                if match[2] in alphabet:
                    values[int(match[1])] = match[2]
            if not values:
                letters = re.sub(r"[ ,;]+", "", block)
                if len(letters) == len(expected) and all(letter in alphabet for letter in letters):
                    values.update(zip(expected, letters))
        else:
            pairs = list(re.finditer(r"(?:\((\d{1,2})\)\s*|(?<!\S)(\d{1,2})(?:\s*[.、:)]\s*|\s+(?=[A-Za-z])))", block))
            for index, pair in enumerate(pairs):
                value = compact(block[pair.end():pairs[index + 1].start() if index + 1 < len(pairs) else len(block)])
                if re.fullmatch(r"[A-Za-z][A-Za-z .'’/|()#\-]{0,80}", value):
                    values[int(pair[1] or pair[2])] = value.strip(" .").replace("##", "/")
    return [values[num] for num in expected] if all(num in values for num in expected) else None


def option_pairs(text, alphabet="ABCDEFGHIJK", allow_joined=False):
    pattern = re.compile(OPTION.pattern.replace("(?<![A-Za-z])", "")) if allow_joined else OPTION
    matches = [match for match in pattern.finditer(text) if (match[1] or match[2]) in alphabet]
    return [(match[1] or match[2], compact(text[match.end():matches[index + 1].start() if index + 1 < len(matches) else len(text)]))
            for index, match in enumerate(matches)]


def resolve_gaps(lines, count, first=None):
    layout = "\n\n".join(lines)
    # Some Word editions print the question number twice around the same blank.
    layout = re.sub(r"\(\s*(\d{1,2})\s*\)\s*(_{2,}\s*\1\s*_{2,})", r"\2", layout)
    # Legacy Word sources use underscored digits, parenthesized numbers or wide spaces.
    numbered = list(GAP.finditer(layout))
    indexes = [int(next(group for group in match.groups() if group).replace("l", "1").replace("I", "1")) for match in numbered]
    if first is None:
        first = indexes[0] if indexes else None
    if first is None:
        return None
    expected = list(range(first, first + count))
    if indexes == expected:
        marker_iter = iter(range(1, count + 1))
        result = GAP.sub(lambda _: f"[{next(marker_iter)}]", layout)
        return result, expected
    # Where the original scan omitted a number, place the gap only if the
    # remaining blanks and every visible number agree in sequence.
    blanks = sorted(numbered + [match for match in UNDERSCORE.finditer(layout)
                     if not any(match.start() < marker.end() and match.end() > marker.start() for marker in numbered)],
                    key=lambda match: match.start())
    if len(blanks) != count:
        return None
    numbered_map = {m.start(): index for m, index in zip(numbered, indexes)}
    if any(numbered_map.get(match.start(), number) != number for match, number in zip(blanks, expected)):
        return None
    pieces, pos = [], 0
    for index, match in enumerate(blanks, 1):
        pieces.extend((layout[pos:match.start()], f"[{index}]"))
        pos = match.end()
    return "".join(pieces) + layout[pos:], expected


def question_choices(text, expected):
    # A converted scan can have an OCR lowercase l in a two-digit question number.
    text = re.sub(r"(?m)^(\d)[lI](?=[.、)]\s)", r"\g<1>1", text)
    rows, numbers = [], []
    for match in NUMBER.finditer(text):
        if int(match[1]) == expected[len(numbers)]:
            numbers.append(match)
            if len(numbers) == len(expected):
                break
    if len(numbers) != len(expected):
        return None
    for i, match in enumerate(numbers):
        end = numbers[i + 1].start() if i + 1 < len(numbers) else len(text)
        section = re.split(r"\n(?:Questions?\s+\d|\(?Section\s+[A-F])", text[match.end():end], maxsplit=1, flags=re.I)[0]
        starts = [entry for entry in OPTION.finditer(section) if (entry[1] or entry[2]) == "A"]
        parsed = None
        for entry in starts:
            for allow_joined in (False, True):
                options = option_pairs(section[entry.start():], "ABCD", allow_joined)
                if sorted(letter for letter, _ in options) == list("ABCD") and all(value for _, value in options):
                    parsed = (entry, options)
                    break
            if parsed:
                break
        if parsed is None:
            return None
        option_start, options = parsed
        stem = compact(section[:option_start.start()])
        rows.append((stem, [value for _, value in sorted(options)]))
    return rows


def boxed_options(lines, alphabet):
    """Consume the consecutive option box, including wrapped table cells."""
    begin = next((i for i, line in enumerate(lines) if re.match(r"^A\s*[.、]", line)), None)
    if begin is None:
        return None
    end = begin
    chunks = []
    while end < len(lines):
        line = lines[end]
        if not re.match(r"^[A-K](?:[.、 \t]|$)", line):
            break
        if line in alphabet:
            end += 1
            while end < len(lines) and IMAGE.fullmatch(lines[end]):
                end += 1
            if end >= len(lines):
                return None
            line += ". " + lines[end]
        chunks.append(line)
        end += 1
        for allow_joined in (False, True):
            pairs = option_pairs("\n".join(chunks), alphabet, allow_joined)
            if [letter for letter, _ in pairs] == list(alphabet):
                return [value for _, value in pairs], lines[:begin] + lines[end:]
    return None


def legacy_answer_lines(lines):
    last = paper_answer_start(lines)
    if last is None:
        return []
    return ["【答案】" + line for line in lines[last + 1:]
            if re.match(r"^\d+\s*(?:[.、)]|[-~–—]\s*\d+)", line)]


def paper_answer_start(lines):
    return next((i for i, line in reversed(list(enumerate(lines)))
                 if re.fullmatch(r"(?:上海\s*英语\s*)?参考答案(?:\s*[:：]?\s*\(?20\d{2}[.年/\-]\d{1,2}\)?)?", line)), None)


def writing_reference(lines, section, number=None):
    headers = re.compile(r"^(?:[IVX]+[.．、 ]*)?" + section + r"\b", re.I)
    for i, line in enumerate(lines):
        if number is not None and (match := NUMBER.match(line)) and int(match[1]) == number:
            text = line[match.end():]
            if re.match(r"[A-Za-z]", text):
                following = lines[i + 1:i + 2]
                alternative = following[0] if following and following[0].startswith("/") else ""
                return compact(text + " " + alternative)
        if number is None and headers.search(line):
            result = []
            for entry in lines[i + 1:]:
                if SECTION.search(entry) or STOP.search(entry) or re.search(r"[\u4e00-\u9fff]{3}", entry):
                    break
                if not re.search(r"[A-Za-z]", entry):
                    break
                result.append(re.sub(r"^\s*51[.、 ]+\s*", "", entry))
            if result:
                return compact(" ".join(result))
    return ""


def reading_blocks(lines):
    markers = [(index, line.strip("()")) for index, line in enumerate(lines)
               if re.fullmatch(r"\([A-D]\)|[A-D]", line)]
    if [letter for _, letter in markers] == ["B", "C"]:
        markers.insert(0, (-1, "A"))
    if [letter for _, letter in markers] in (list("ABC"), list("ABCD")):
        for index, (start, letter) in enumerate(markers):
            yield letter, lines[start + 1:markers[index + 1][0] if index + 1 < len(markers) else len(lines)], False
        return
    # Several annotated editions reset the question numbering for each passage.
    # Their passage numbers are followed by a full paragraph or stand alone.
    starts = [(i, int(match[1]), match[2].strip()) for i, line in enumerate(lines)
              if (match := re.fullmatch(r"(\d{1,2})\.\s*(?:\(\d+分\)\s*)?(.*)", line))
              and (not match[2].strip() or len(match[2].split()) >= 16)]
    for index in range(len(starts) - 2):
        three = starts[index:index + 3]
        if [entry[1] for entry in three] != list(range(three[0][1], three[0][1] + 3)):
            continue
        chunks = []
        for slot, (start, _, first_line) in enumerate(three):
            end = three[slot + 1][0] if slot < 2 else len(lines)
            body = ([first_line] if first_line else []) + lines[start + 1:end]
            if not any(re.match(r"^\(1\)\s*\S", line) for line in body):
                break
            chunks.append((chr(65 + slot), body, True))
        if len(chunks) == 3:
            yield from chunks
            return


def listening_transcript(lines):
    """Read the recording appendix, preserving dialogue, passages and spoken questions."""
    headings = [i for i, line in enumerate(lines)
                if len(line) <= 85 and not line.startswith("答案及") and
                re.search(r"听力原文|录音文字稿|^Listening Script$", line, re.I)]
    if not headings:
        headings = [i for i, line in enumerate(lines) if line.lower() == "listening comprehension" and i > 25]
    for start in reversed(headings):
        body = []
        for line in lines[start + 1:]:
            if re.match(r"^(?:II\.?\s+)?Grammar\s+and\s+Vocabulary\b|^听说(?:测试|部分)|^参考答案", line, re.I):
                break
            if line.startswith("[[") or ANSWER.search(line):
                continue
            if re.match(r"^Section [AB]\b|^Questions?\s+\d+\s+(?:through|to|[-–])|^\d{1,2}[.、]\s*[MW]:", line, re.I):
                body.append("")
            body.append(line)
        if sum(bool(re.match(r"^(?:\d{1,2}[.、]\s*)?[MW]\s*:", line, re.I)) for line in body) >= 20:
            return "\n".join(body).strip()
    return ""


def listening_exercise(lines, paper_audio):
    head = next((index for index, line in enumerate(lines[:25])
                 if re.search(r"Listening\s+Comprehension", line, re.I)), None)
    if head is None:
        return None
    end = next((i for i in range(head + 1, len(lines))
                if re.search(r"Grammar\s+and\s+Vocabulary|^答案及听力原文", lines[i], re.I)), len(lines))
    block = lines[head + 1:end]
    if end < len(lines) and lines[end].startswith("答案及"):
        block += lines[end:end + 5]
    clean_lines, keys, spoken = [], [], []
    qnum, skipping = 0, False
    for line in block:
        numbered = NUMBER.match(line)
        if numbered and int(numbered[1]) == qnum + 1 and qnum < 20:
            qnum += 1
            skipping = False
        if (match := re.fullmatch(r"【解答】\s*([A-D])\s*\.?", line)) and qnum:
            keys.append(f"【答案】{qnum}. {match[1]}")
        elif ANSWER.search(line):
            keys.append(line)
            match = ANSWER.search(line)
            single = re.fullmatch(r"\s*([A-D])\s*", line[match.end():])
            if single and qnum:
                keys[-1] = f"【答案】{qnum}. {single[1]}"
            skipping = True
        elif STOP.search(line) or re.search(r"^【听力原文】|^答案及听力原文|^Section\s+[AB]\b|^Directions?[:：]|^Questions?\s+\d", line, re.I):
            skipping = True if STOP.search(line) or line.startswith("答案") else skipping
        elif not skipping:
            clean_lines.append(line)
        elif re.match(r"^(?:【原文】)?(?:[MW]|Narrator|Man|Woman)\s*:", line, re.I):
            spoken.append(line.removeprefix("【原文】"))
    for i, line in enumerate(block[:-1]):
        if ANSWER.fullmatch(line):
            keys.append(line + block[i + 1])
    numbers = range(1, 21)
    choices = question_choices("\n".join(clean_lines), numbers)
    if not choices:
        option_lines = [re.sub(r"^\d{1,2}[.、]\s*", "", line) for line in clean_lines
                        if re.match(r"^(?:\d{1,2}[.、]\s*)?[A-D][.、]", line)]
        option_rows = option_pairs("\n".join(option_lines), "ABCD")
        if [letter for letter, _ in option_rows] == list("ABCD" * 20):
            choices = [("", [value for _, value in option_rows[i:i + 4]])
                       for i in range(0, len(option_rows), 4)]
    answers = answer_key(keys, numbers, "ABCD")
    if not choices or not answers:
        return None
    return {"format": "shanghai-gaokao-listening-original", "detail": "20 题 / 25 分",
            "questions": [{"section": "A" if i < 10 else "B", "question": stem,
                           "options": options, "answer": ord(key) - 65}
                          for i, ((stem, options), key) in enumerate(zip(choices, answers))],
            "script": listening_transcript(lines) or "\n".join(spoken), "hasRecording": bool(paper_audio)}


def speaking_exercises(lines):
    first = next((i for i, line in enumerate(lines)
                  if re.match(r"^II[.、 ]+(?:(?:Listening\s+(?:and|&)\s+)?Speaking)\b", line, re.I)), None)
    if first is None:
        return
    body = lines[first + 1:]
    end = next((i for i, line in enumerate(body)
                if ANSWER.search(line) or re.match(r"^II[.、 ]+(?:(?:Listening\s+(?:and|&)\s+)?Speaking)\b", line, re.I)), len(body))
    part = "II"
    markers = []
    for index, line in enumerate(body[:end]):
        if re.match(r"^III[.、 ]+Listening\s+(?:and|&)\s+Speaking", line, re.I):
            markers.append((index, "", ""))
            part = "III"
        elif match := re.fullmatch(r"Section\s*([A-F])(?:\s+.*)?", line, re.I):
            markers.append((index, part, match[1]))
    found = set()
    for index, (start, part, label) in enumerate(markers):
        if not label or (part, label) in found:
            continue
        found.add((part, label))
        chunk = body[start + 1:markers[index + 1][0] if index + 1 < len(markers) else end]
        if not chunk:
            continue
        yield {"prompt": "\n\n".join(chunk), "detail": "听说原卷 · " + part + " Section " + label,
               "speakingSection": label, "speakingPart": part,
               "needsPromptAudio": bool(re.search(r"\byou will hear\b", chunk[0], re.I))}


def speaking_recordings(document, item):
    part, section = item["speakingPart"], item["speakingSection"]
    files = sorted({*document.parent.glob("*.mp3"), *document.with_suffix("").glob("*.mp3")})
    for file in files:
        name = clean(file.stem)
        if "宝山" in document.name:
            if section == "E" and (match := re.search(r"Section\s*E(\d)$", name)):
                yield f"第 {match[1]} 句", file
            elif section != "E" and re.search(r"SectionA-D\s*&\s*SectionF", name):
                yield "合卷录音（Section A–D、F）", file
        elif "奉贤" in document.name:
            if (part, section) == ("III", "B") and "III SectionB" in name:
                yield "合卷录音（II Section A–D、III Section B）", file
        elif "卷" in document.name:
            volume = re.search(r"卷\d", document.name)
            if volume and volume[0] in name and (match := re.search(rf"(?<!I){part}\s+Section\s+{section}(.*)$", name)):
                suffix = match[1].strip("- ")
                yield "原卷录音" + (" · " + suffix if suffix else ""), file


def speaking_tts_entries(item):
    lines = item["prompt"].split("\n\n")
    if len(lines) != 5 or not re.search(r"\bmake quick responses\b", lines[0], re.I):
        return []
    entries = []
    for number, line in enumerate(lines[1:], 1):
        match = re.fullmatch(rf"{number}[.、]\s*(.+)", line)
        if not match:
            return []
        sentence = match[1]
        name = "eleven-response-" + digest(sentence) + ".mp3"
        entries.append(({"label": f"第 {number} 句", "file": "img/listening/exams/" + name,
                         "provider": "elevenlabs"}, sentence))
    return entries


def audio_candidates(names):
    files = [str(name) for name in names if Path(name).suffix.lower() in (".mp3", ".wav")
             and not re.search(r"听说|Section", Path(name).stem, re.I)]
    numbered = [name for name in files if Path(name).stem.isdecimal()]
    if len(numbered) >= 10 and len(numbered) == len(files):
        return sorted(numbered, key=lambda name: int(Path(name).stem))
    if len(files) == 1:
        return files
    return []


def convert_audio(names, read, target):
    if target.is_file() and target.stat().st_size > 1024:
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="sh-exam-audio-") as tmp:
        work = Path(tmp)
        paths = []
        for index, name in enumerate(names):
            part = work / (str(index) + Path(name).suffix)
            part.write_bytes(read(name))
            paths.append(part)
        command = [shutil.which("ffmpeg") or "ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]
        if len(paths) == 1:
            command += ["-i", str(paths[0])]
        else:
            playlist = work / "recordings.txt"
            playlist.write_text("".join(f"file '{part.name}'\n" for part in paths), encoding="ascii")
            command += ["-f", "concat", "-safe", "1", "-i", str(playlist)]
        output = work / "exam.mp3"
        subprocess.run(command + ["-vn", "-ac", "1", "-ar", "24000", "-c:a", "libmp3lame", "-b:a", "40k", str(output)], check=True)
        shutil.copyfile(output, target)


def exam_exercises(sections, meta, legacy_keys=(), appendix=()):
    for kind in ("grammar", "eleven-ten", "cloze", "six-four"):
        lines = sections.get(kind, [])
        body = question_text(lines)
        if not body:
            continue
        count = {"grammar": 10, "eleven-ten": 10, "cloze": 15, "six-four": 4}[kind]
        if kind == "grammar":
            numbered_gaps = list(GAP.finditer("\n\n".join(body)))
            if 10 < len(numbered_gaps) <= 15 and resolve_gaps(body, len(numbered_gaps)):
                count = len(numbered_gaps)
        if kind == "cloze" and meta["year"] < 2017:
            observed = len([line for line in body if re.match(r"^\d{1,2}[.、 ]+A\s*[.、]", line)])
            if observed in (15, 20):
                count = observed
        options = []
        if kind in ("eleven-ten", "six-four"):
            alphabet = "ABCDEFGHIJK" if kind == "eleven-ten" else "ABCDEF"
            box = boxed_options(body, alphabet)
            if not box:
                continue
            options, body = box
            if not all(options):
                continue
        if kind == "cloze":
            start = next((i for i, line in enumerate(body)
                          if re.match(r"^\d{1,2}[.、 ]+A\s*[.、]", line)
                          or (re.fullmatch(r"\d{1,2}[.、)]", line) and i + 1 < len(body)
                              and re.match(r"^A\s*[.、]", body[i + 1]))), None)
            if start is None:
                continue
            raw_choices = "\n".join(body[start:])
            body = body[:start]
        guessed_start = {"grammar": (1, 21), "eleven-ten": (11, 31), "cloze": (21, 41), "six-four": (47, 67)}[kind]
        gap = resolve_gaps(body, count) or next((item for first in guessed_start
              if (item := resolve_gaps(body, count, first))), None)
        if not gap:
            continue
        passage, numbers = gap
        alphabet = {"eleven-ten": "ABCDEFGHIJK", "cloze": "ABCD", "six-four": "ABCDEF"}.get(kind)
        keys = answer_key(lines, numbers, alphabet) or answer_key(legacy_keys, numbers, alphabet)
        if not keys and kind == "eleven-ten":
            printed_words = answer_key(lines, numbers) or []
            by_word = {value.casefold(): letter for letter, value in zip(alphabet, options)}
            if printed_words and all(value.casefold() in by_word for value in printed_words):
                keys = [by_word[value.casefold()] for value in printed_words]
        if not keys:
            continue
        if kind == "grammar":
            questions = [{"answer": value} for value in keys]
        elif kind == "cloze":
            choices = question_choices(raw_choices, numbers)
            if not choices:
                continue
            questions = [{"options": choices[index][1], "answer": ord(letter) - 65} for index, letter in enumerate(keys)]
        else:
            if len(set(keys)) != count:
                continue
            answers = [ord(letter) - 65 for letter in keys]
            if kind == "six-four":
                yield kind, {"passage": passage, "options": options, "answers": answers, "detail": "4 空 · 6 个选项"}
                continue
            questions = [{"answer": options[index]} for index in answers]
        item = {"passage": passage, "questions": questions, "detail": f"{count} 空"}
        if options:
            item["options"] = options
            item["distractor"] = next(value for value in options if value not in {question["answer"] for question in questions})
        yield kind, item

    lines = sections.get("reading", [])
    for letter, block, local_numbers in reading_blocks(lines):
        body = question_text(block)
        first = next(((i, int(m[1])) for i, line in enumerate(body)
                      if (m := NUMBER.match(line)) and
                      (int(m[1]) == 1 and line.startswith("(1)") if local_numbers else
                       36 <= int(m[1]) <= (85 if meta["year"] < 2017 else 66))), None)
        if not first or first[0] == 0:
            continue
        start, number = first
        raw = "\n".join(body[start:])
        found = [int(match[1]) for match in NUMBER.finditer(re.sub(r"(?m)^(\d)[lI](?=[.、)]\s)", r"\g<1>1", raw))]
        stop_number = number
        while stop_number in found and stop_number - number < 6:
            stop_number += 1
        numbers = list(range(number, stop_number))
        if len(numbers) < 2:
            continue
        keys = answer_key(block, numbers, "ABCD") or (None if local_numbers else answer_key(legacy_keys, numbers, "ABCD"))
        if local_numbers and keys:
            # The annotated source may print the key next to each question.
            key_by_number = dict(zip(numbers, keys))
            raw = "\n".join(
                re.sub(r"\s+" + key_by_number[int(match[1])] + r"\s*\.?$", "", line)
                if (match := NUMBER.match(line)) and int(match[1]) in key_by_number else line
                for line in raw.split("\n")
            )
        choices = question_choices(raw, numbers)
        if not choices or not keys or not all(stem for stem, _ in choices):
            continue
        questions = []
        for (stem, options), key in zip(choices, keys):
            if local_numbers:
                stem = re.sub(r"\s+" + key + r"\s*\.?$", "", stem)
            questions.append({"q": stem, "options": options, "answer": ord(key) - 65})
        yield "reading", {"passage": "\n\n".join(body[:start]), "readingType": letter,
                          "detail": f"{letter} 篇 · {len(keys)} 题", "questions": questions}

    if lines := sections.get("writing"):
        prompt = writing_prompt(lines)
        if meta["paperTitle"] == "2021 上海秋考" and "1.推荐其中一门课程;\n" in prompt and "\n2." not in prompt:
            # Both local editions omit this line. The contemporaneous report at
            # https://www.gaokao.com/e/20210608/60bf510565351.shtml confirms the task, not its exact wording.
            prompt = prompt.replace("1.推荐其中一门课程;\n",
                                    "1. 推荐其中一门课程；\n2. 比较两门课程，并说明你的推荐理由。\n", 1)
            prompt = prompt.replace("外国朋友 Bil 的邮件", "外国朋友 Bill 的邮件", 1)
        if re.search(r"[\u4e00-\u9fff]{4}", prompt):
            yield "writing", {"prompt": prompt, "detail": "原卷写作任务",
                              "reference": next(answer_blocks(lines), "") or writing_reference(appendix, "Guided Writing")}

    if lines := sections.get("translate"):
        for index, line in enumerate(lines):
            if not (match := NUMBER.match(line)) or not re.search(r"[\u4e00-\u9fff]{3}", line):
                continue
            prompt = line[match.end():].removesuffix("(汉译英)").strip()
            if not re.search(r"\([A-Za-z][^()]*\)", prompt):
                continue
            ref = next(answer_blocks(lines[index + 1:index + 9]), "")
            ref = ref or writing_reference(appendix, "Translation", int(match[1]))
            if ref and re.match(r"[A-Za-z]", ref):
                yield "translate", {"prompt": prompt, "ref": ref, "detail": f"原卷第 {match[1]} 题"}


def summary_exercise(data, name, meta, lines, appendix):
    record = SUMMARY["extract_record"](data, name, meta["sourceType"], meta["paperTitle"], meta["year"])
    if record and record["referenceSummary"]:
        record.pop("digest", None)
        return record
    body = question_text(lines)
    body = [line for line in body if not UNDERSCORE.search(line) and not re.fullmatch(r"51[.、)]?", line)]
    if not body:
        return None
    title = body.pop(0) if len(body[0].split()) <= 14 and len(body) > 1 else meta["paperTitle"]
    passage = "\n\n".join(body)
    word_count = len(re.findall(r"[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*", passage))
    reference = next(answer_blocks(lines), "") or writing_reference(appendix, "Summary Writing", 51)
    reference = reference or writing_reference(appendix, "Summary Writing")
    reference = re.sub(r"\s*\(\d+\s+words?\)\s*$", "", reference, flags=re.I)
    if word_count < 175 or not 20 <= len(reference.split()) <= 100 or re.search(r"[\u4e00-\u9fff]{3}", reference):
        return None
    return {"title": title, "passage": passage, "referenceSummary": reference, "wordCount": word_count,
            "sourceLabel": meta["paperTitle"], "taskPrompt": "Summarize the passage in no more than 60 words."}


def process_sources(root, legacy=None):
    for folder, year in ((root / "exams" / "2025yimo", 2025), (root / "exams" / "2026yimo", 2026)):
        for path in sorted(folder.rglob("*.docx")):
            if re.search(r"解析版|答案在文末", path.name) and not re.search(r"听力\s*[+＋和与]\s*听说", path.name):
                audio = [] # Listening-only documents/recordings are matched separately.
                yield str(path.relative_to(root)), path.read_bytes(), paper_metadata(path.name, "mock1", year), audio, None
    for path in sorted(p for base in root.glob("3.上海*/真题") for p in base.rglob("*.docx")):
        if re.search(r"解析版|答案卷", path.name):
            meta = paper_metadata(path.name)
            audio = audio_candidates(p for p in path.parent.glob("*.mp3") if meta and str(meta["year"]) in p.stem)
            yield str(path.relative_to(root)), path.read_bytes(), meta, audio, lambda name: Path(name).read_bytes()
    if legacy:
        for path in sorted(legacy.glob("*.docx")):
            meta = paper_metadata(path.name)
            if not meta:
                continue
            season = "春" if meta["sourceType"] == "spring-gaokao" else "秋"
            audio = audio_candidates(p for base in root.glob("3.上海*/真题")
                                     for p in base.rglob(f"*{meta['year']}*{season}*.mp3"))
            yield "历年高考/" + path.with_suffix(".doc").name, path.read_bytes(), meta, audio, lambda name: Path(name).read_bytes()
    for path in sorted(p for folder in root.glob("*听说专项汇编*") if folder.is_dir() for p in folder.rglob("*.docx")):
        audio = audio_candidates(p for p in path.parent.glob("*.mp3") if path.stem.replace(" ", "") == p.stem.replace(" ", ""))
        yield str(path.relative_to(root)), path.read_bytes(), paper_metadata(path.name, "mock1", 2026), audio, lambda name: Path(name).read_bytes()
    for archive in sorted(root.glob("*2021-2024.zip")):
        with zipfile.ZipFile(archive, metadata_encoding="gbk") as zipped:
            names = sorted(zipped.namelist())
            audio_by_folder = defaultdict(list)
            for name in names:
                if name.lower().endswith((".mp3", ".wav")):
                    audio_by_folder[name.split("/")[0]].append(name)
            for name in names:
                if name.endswith(".docx") and re.search(r"解析版|答案卷", name):
                    audio = audio_candidates(audio_by_folder[name.split("/")[0]])
                    yield name, zipped.read(name), paper_metadata(name), audio, zipped.read


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, default=SUMMARY["ROOT"])
    parser.add_argument("--output", type=Path, default=PROJECT / "js/shanghai-practice-bank.js")
    parser.add_argument("--report", type=Path)
    parser.add_argument("--audio-dir", type=Path)
    parser.add_argument("--image-dir", type=Path)
    parser.add_argument("--legacy-dir", type=Path, help="Directory of locally converted legacy .doc sources")
    parser.add_argument("--previous", type=Path, help="Earlier bank used to preserve exercise IDs across source fixes")
    parser.add_argument("--refresh-materials", action="store_true",
                        help="Refresh existing writing prompts and reading images in the previous bank")
    parser.add_argument("--refresh-listening-transcripts", action="store_true",
                        help="Fill missing transcripts in the existing output bank from its source papers")
    args = parser.parse_args()
    if args.refresh_listening_transcripts:
        prefix = "window.SHANGHAI_PRACTICE_BANK = "
        raw = args.output.read_text(encoding="utf-8")
        bank = json.loads(raw.removeprefix(prefix).rstrip(";\n"))
        refreshed = 0
        for item in bank["listening"]:
            if item.get("script"):
                continue
            source = args.source.joinpath(*re.split(r"[\\/]+", item["origin"]))
            if source.suffix.lower() == ".docx" and source.is_file():
                script = listening_transcript(paragraphs(source.read_bytes()))
                if script:
                    item["script"] = script
                    refreshed += 1
        if refreshed:
            args.output.write_text(prefix + json.dumps(bank, ensure_ascii=False, separators=(",", ":")) + ";\n",
                                   encoding="utf-8", newline="\n")
        print(f"Imported {refreshed} listening transcripts")
        return
    previous_slots = defaultdict(list)
    if args.previous:
        previous = json.loads(args.previous.read_text(encoding="utf-8").split(" = ", 1)[1].rstrip(";\n"))
        for kind in ("grammar", "eleven-ten", "cloze", "six-four", "reading", "writing", "listening"):
            for item in previous.get(kind, []):
                previous_slots[kind, item["origin"], item.get("readingType")].append(item)
    if args.refresh_materials and (not args.previous or not args.image_dir):
        parser.error("--refresh-materials requires --previous and --image-dir")
    seen, catalog, coverage = set(), defaultdict(list), []
    for name, data, meta, paper_audio, read_audio in process_sources(args.source, args.legacy_dir):
        if not meta:
            continue
        images = {} if args.image_dir else None
        lines = paragraphs(data, images)
        appendix_start = paper_answer_start(lines)
        appendix = lines[appendix_start + 1:] if appendix_start is not None else []
        sections = main_sections(lines if appendix_start is None else lines[:appendix_start])
        found = Counter()
        items = list(exam_exercises(sections, meta, legacy_answer_lines(lines), appendix))
        if summary := summary_exercise(data, name, meta, sections.get("summary", []), appendix):
            items.append(("summary", summary))
        for item in speaking_exercises(lines):
            items.append(("speaking", item))
        if item := listening_exercise(lines, paper_audio):
            items.append(("listening", item))
        for kind, item in items:
            content = compact(item.get("passage") or item.get("prompt") or "")
            if kind == "listening":
                content = " ".join(option for row in item["questions"] for option in row["options"])
            fingerprint = (kind, digest(re.sub(r"[^\w]+", "", content.casefold())))
            found[kind] += 1
            if fingerprint in seen:
                continue
            seen.add(fingerprint)
            prior_matches = previous_slots[kind, name, item.get("readingType")]
            prior = prior_matches[0] if len(prior_matches) == 1 else None
            suffix = " · " + item["readingType"] + " 篇" if item.get("readingType") else ""
            if item.get("speakingSection"):
                volume = re.search(r"卷\d", name)
                suffix = (" · " + volume[0] if volume else "") + " · " + item["speakingPart"] + " Section " + item["speakingSection"]
            if kind == "listening" and paper_audio and args.audio_dir:
                audio_name = Path(prior["audioFile"]).name if prior and prior.get("audioFile") else fingerprint[1] + ".mp3"
                convert_audio(paper_audio, read_audio, args.audio_dir / audio_name)
                item["audioFile"] = "img/listening/exams/" + audio_name
            if kind == "speaking" and args.audio_dir:
                item["recordings"] = []
                for label, file in speaking_recordings(args.source / name, item):
                    audio_name = digest(str(file.relative_to(args.source))) + ".mp3"
                    convert_audio([file], Path.read_bytes, args.audio_dir / audio_name)
                    item["recordings"].append({"label": label, "file": "img/listening/exams/" + audio_name})
                if item["needsPromptAudio"] and not item["recordings"]:
                    entries = speaking_tts_entries(item)
                    if entries and all((args.audio_dir / Path(recording["file"]).name).is_file()
                                       for recording, _ in entries):
                        item["recordings"] = [recording for recording, _ in entries]
            if images:
                for filename in set(IMAGE.findall(json.dumps(item, ensure_ascii=False))):
                    args.image_dir.mkdir(parents=True, exist_ok=True)
                    (args.image_dir / filename).write_bytes(images[filename])
            catalog[kind].append({**meta, "id": prior["id"] if prior else "sh-exam:" + kind + ":" + fingerprint[1],
                                  **item, "title": item.get("title") or meta["paperTitle"] + suffix,
                                  "origin": name})
        expected = {"reading": 3 if meta["year"] >= 2017 else 1, "translate": 4 if meta["year"] >= 2017 else 1}
        incomplete = {kind: {"detected": expected.get(kind, 1), "imported": found[kind]}
                      for kind in sections if found[kind] < expected.get(kind, 1)}
        if paper_audio and not found["listening"]:
            incomplete["listening"] = {"detected": 1, "imported": 0, "note": "原录音在，题目与答案尚未完整匹配"}
        coverage.append({"paper": meta["paperTitle"], "origin": name, "found": dict(found), "sections": list(sections),
                         **({"incomplete": incomplete} if incomplete else {})})
    for kind in catalog:
        catalog[kind].sort(key=lambda item: (-item["year"], item["sourceType"], item["title"]))
    if args.refresh_materials:
        writing = {row["id"]: row["prompt"] for row in catalog["writing"]}
        for row in previous["writing"]:
            if row["id"] in writing:
                row["prompt"] = writing[row["id"]]
        reading = {row["id"]: row for row in catalog["reading"]}
        for row in previous["reading"]:
            newer = reading.get(row["id"])
            if not newer or len(row["questions"]) != len(newer["questions"]):
                continue
            # Only update a field when it gains figures without changing its text.
            def add_figures(old, new):
                strip = lambda value: compact(IMAGE.sub("", value))
                return new if strip(old) == strip(new) and set(IMAGE.findall(new)) > set(IMAGE.findall(old)) else old
            row["passage"] = add_figures(row["passage"], newer["passage"])
            for old, new in zip(row["questions"], newer["questions"]):
                if old["answer"] == new["answer"] and len(old["options"]) == len(new["options"]):
                    old["q"] = add_figures(old["q"], new["q"])
                    old["options"] = [add_figures(a, b) for a, b in zip(old["options"], new["options"])]
        catalog = previous
    if not catalog["reading"] or not catalog["grammar"]:
        raise ValueError("Core categories are empty")
    args.output.write_text("window.SHANGHAI_PRACTICE_BANK = " + json.dumps(catalog, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    stats = {"paperDocuments": len(coverage), "byType": {kind: len(rows) for kind, rows in catalog.items()}}
    if args.report:
        args.report.write_text(json.dumps({**stats, "papers": coverage}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(stats, ensure_ascii=False))


if __name__ == "__main__":
    main()
