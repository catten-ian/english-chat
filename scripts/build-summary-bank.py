#!/usr/bin/env python3
"""Build the prepared Shanghai Summary Writing bank from the user's local exams.

This is an authoring utility. It reads DOCX files and the 2021-2024 mock archive
from study/english, keeps only source passages with an answer key, removes exact
duplicates, and emits the static browser payload consumed by the beta Game.
"""
from __future__ import annotations

import hashlib
import io
import json
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(r"F:\my_doc\code\study\english")
PROJECT = Path(__file__).resolve().parents[1]
OUTPUT = PROJECT / "js" / "summary-bank.js"
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def docx_paragraphs(data: bytes) -> list[str]:
    with zipfile.ZipFile(io.BytesIO(data)) as doc:
        root = ET.fromstring(doc.read("word/document.xml"))
    return ["".join(node.text or "" for node in para.findall(".//" + W + "t")).strip()
            for para in root.findall(".//" + W + "p")]


def find_summary_start(paragraphs: list[str]) -> int | None:
    for i, text in enumerate(paragraphs):
        if re.search(r"summary\s*writing", text, re.I) or re.search(
            r"summarize.{0,180}60\s*words", text, re.I
        ):
            return i
    return None


def extract_record(data: bytes, name: str, source_type: str, source_label: str,
                   year: int) -> dict | None:
    try:
        paragraphs = docx_paragraphs(data)
    except Exception:
        return None
    start = find_summary_start(paragraphs)
    if start is None:
        return None

    direction = start
    for i in range(start, min(start + 4, len(paragraphs))):
        if re.search(r"summarize.{0,180}60\s*words", paragraphs[i], re.I):
            direction = i
            break

    passage_paras: list[str] = []
    for text in paragraphs[direction + 1:]:
        item = text.strip()
        if not item:
            continue
        if re.fullmatch(r"[_\-—.\s]{18,}", item):
            break
        if re.search(r"【答案】|\[答案\]|^Answer\b", item, re.I):
            break
        if re.match(r"^(?:IV|V|VI|4|5|6)[.．、 ]*Translation\b", item, re.I):
            break
        if re.match(r"^(?:IV|V|VI)[.．、 ]*(?:翻译|写作)\b", item, re.I):
            break
        passage_paras.append(item)
    if not passage_paras:
        return None

    title = passage_paras[0]
    passage = "\n\n".join(passage_paras[1:])
    words = re.findall(r"[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*", passage)
    if len(words) < 180:
        return None

    answer_start = None
    for i in range(direction + 1, len(paragraphs)):
        match = re.search(r"【(?:参考)?答案[^】]*】|\[答案[^\]]*\]|(?:^|\s)Answer\s*[:：]", paragraphs[i], re.I)
        if match:
            answer_start = (i, match.end())
            break
    reference_parts: list[str] = []
    if answer_start:
        i, offset = answer_start
        if paragraphs[i][offset:].strip():
            reference_parts.append(paragraphs[i][offset:].strip())
        for text in paragraphs[i + 1:]:
            if re.search(r"【(?:解析|分析|点拨|详解)】|\[(?:解析|分析)\]|^Analysis\b|^IV[.．、 ]*Translation|^V[.．、 ]*Translation", text, re.I):
                break
            if re.match(r"^【(?:参考)?答案[^】]*】", text, re.I):
                break
            if text.strip() and not re.fullmatch(r"[_\-—.\s]{8,}", text.strip()):
                reference_parts.append(text.strip())
        reference = " ".join(reference_parts).strip()
    else:
        reference = ""
    reference = re.sub(r"^(?:范文|参考答案|Sample\s+answer)\s*[:：]?\s*", "", reference, flags=re.I)
    reference = re.sub(r"^\d+[.．、:： ]+", "", reference)
    if len(re.findall(r"[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*", reference)) > 120:
        reference = ""

    note_parts: list[str] = []
    collecting = False
    for text in paragraphs:
        if re.search(r"要点摘录|Key\s*points", text, re.I):
            collecting = True
            tail = re.split(r"要点摘录|Key\s*points", text, maxsplit=1, flags=re.I)[-1]
            if tail.strip():
                note_parts.append(tail.strip())
            continue
        if collecting and re.search(r"缜密构思|遣词造句|高分句型|\[解析\]", text, re.I):
            break
        if collecting and text.strip():
            note_parts.append(text.strip())
    key_points = "\n".join(note_parts)

    normalized = re.sub(r"\s+", " ", passage).strip().casefold()
    digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()
    id_seed = f"{source_type}|{source_label}|{year}|{title}|{digest[:12]}"
    return {
        "id": hashlib.sha1(id_seed.encode("utf-8")).hexdigest()[:12],
        "year": year,
        "sourceType": source_type,
        "sourceLabel": source_label,
        "title": title,
        "taskPrompt": re.sub(r"\s+", " ", re.sub(r"^\s*\d+[.．、 ]*Directions:\s*", "", paragraphs[direction], flags=re.I)).strip(),
        "passage": passage,
        "referenceSummary": reference,
        "keyPointNotes": key_points,
        "wordCount": len(words),
        "origin": name,
        "digest": digest,
    }


def source_from_name(name: str, fallback_year: int = 0) -> tuple[str, str, int]:
    years = re.findall(r"20\d{2}", name)
    year_match = years[-1] if years else None
    year = int(year_match) if year_match else fallback_year
    if re.search(r"二模|第二次|第2次|高考二", name):
        kind = "mock2"
        label = f"{year} 二模"
    elif re.search(r"三模|第三次|第3次|高考三", name):
        kind = "mock3"
        label = f"{year} 三模"
    elif re.search(r"一模|第一次|第1次|高考一", name):
        kind = "mock1"
        label = f"{year} 一模"
    elif "秋季高考" in name or "秋考" in name:
        kind = "gaokao"
        label = f"{year} 上海秋季高考"
    elif "春季高考" in name or "春考" in name:
        kind = "spring-gaokao"
        label = f"{year} 上海春季高考"
    else:
        kind = "mock"
        label = f"{year} 模拟卷"
    district = re.search(r"上海市?(.{1,8}?区)", name)
    if district:
        label += " · " + district.group(1)
    return kind, label, year


def collect_directory_sources() -> list[dict]:
    rows: list[dict] = []
    for folder, year in ((ROOT / "exams" / "2025yimo", 2025),
                         (ROOT / "exams" / "2026yimo", 2026)):
        if not folder.exists():
            continue
        for path in folder.rglob("*.docx"):
            if not re.search(r"解析版", path.name):
                continue
            record = extract_record(path.read_bytes(), path.name, "mock1", f"{year} 一模", year)
            if record:
                district = re.search(r"上海市?(.{1,8}?区)", str(path.parent))
                if district:
                    record["sourceLabel"] += " · " + district.group(1)
                rows.append(record)
    gaokao_roots = [
        ROOT / "3.上海历年英语真题 1990-2025 含春考17-23有听力" / "真题"
    ]
    for root in gaokao_roots:
        if not root.exists():
            continue
        for path in root.rglob("*解析版*.docx"):
            kind, label, year = source_from_name(path.name, 0)
            if kind not in ("gaokao", "spring-gaokao"):
                continue
            record = extract_record(path.read_bytes(), path.name, kind, label, year)
            if record:
                rows.append(record)
    return rows


def collect_archive_sources() -> list[dict]:
    archive = ROOT / "3. 上海高考英语一模二模三模2021-2024.zip"
    if not archive.exists():
        return []
    rows: list[dict] = []
    with zipfile.ZipFile(archive, metadata_encoding="gbk") as outer:
        for name in outer.namelist():
            if not name.lower().endswith(".docx") or not re.search(r"解析版", name):
                continue
            kind, label, year = source_from_name(name)
            if kind not in ("mock1", "mock2", "mock3"):
                continue
            record = extract_record(outer.read(name), name, kind, label, year)
            if record:
                rows.append(record)
    return rows


def main() -> None:
    rows = collect_directory_sources() + collect_archive_sources()
    # Keep the explanation copy when duplicate originals appear in both archives.
    unique: dict[str, dict] = {}
    for row in rows:
        digest = row["digest"]
        previous = unique.get(digest)
        if previous is None or (row["referenceSummary"] and not previous["referenceSummary"]):
            unique[digest] = row
    bank = sorted(unique.values(), key=lambda row: (row["year"], row["sourceType"], row["sourceLabel"], row["title"]))
    for row in bank:
        row.pop("digest", None)
    OUTPUT.write_text("window.SHANGHAI_SUMMARY_BANK = " + json.dumps(bank, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    counts: dict[str, int] = {}
    for row in bank:
        counts[row["sourceType"]] = counts.get(row["sourceType"], 0) + 1
    print(json.dumps({"count": len(bank), "bySource": counts, "output": str(OUTPUT)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
