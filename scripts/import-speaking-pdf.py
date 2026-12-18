"""Import the scanned speaking-paper PDF into the browser question bank.

The source PDF is image-only.  OCR output is intentionally kept as an input
artifact so the parser can be rerun without repeatedly rendering the PDF.
Only question prompts are imported; answer-analysis blocks and watermarks are
discarded.  The PDF's I.A-D and II.A-B sections are mapped to A-F so every
imported paper remains a complete six-section speaking paper.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import re
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
SECTION_HEADING = re.compile(r"^(?:I|Il|l|II|III)?[.、 ]*.*?(?:Speaking|Listening and Speaking)\s+Section\s+([A-F])", re.I)
ANSWER_MARK = re.compile(r"(?:参考答案|答案|��|�{2,}).*", re.I)
NOISE = re.compile(r"^(?:题干信息|00:00|解析|隐藏解析|听力原文|题目分析|\[?参考答案\]?)$", re.I)
ENGLISH = re.compile(r"[A-Za-z]{2,}")


def compact(text: str) -> str:
    text = re.sub(r"\s+", " ", text.replace("\u00a0", " ")).strip()
    replacements = {
        "Qrk": "York", "retords": "records", "callec cMil": "called civil",
        "cMil": "civil", "infomation": "information", "bomn": "born",
        "hownuch": "how much", "wouid": "would", "ard he": "and he",
        "Wnen": "When", "prosramthat": "program that", "he cessarily": "necessarily",
        "whenyou": "when you", "Thal": "That", "akways": "always",
        "wa start": "to start", "eary": "early", "anc which": "and which",
        "Tace in": "race in", "guestions": "questions", "qestions": "questions",
        "Itwasdinnertime": "It was dinner time", "Hip hop'''s": "Hip hop's",
        "RE IS AWI": "", "s coming into": "'s coming into",
    }
    for old, new in replacements.items():
        text = text.replace(old, new)
    return text


def is_answer(line: str) -> bool:
    return bool(ANSWER_MARK.search(line) or re.match(r"^\s*(?:答|��|�{2,})\s*\d*\s*[:：]", line))


def clean_lines(lines: list[str]) -> list[str]:
    result: list[str] = []
    for raw in lines:
        line = compact(raw)
        if not line or NOISE.fullmatch(line) or is_answer(line):
            continue
        # Watermarks and OCR-only Chinese annotations are not part of prompts.
        if not ENGLISH.search(line) and not re.match(r"^\d+[.)]", line):
            continue
        if re.fullmatch(r"[A-Za-z]{1,3}\s*", line):
            continue
        result.append(line)
    return result


def section_chunks(lines: list[str]) -> dict[str, list[str]]:
    markers: list[tuple[str, int]] = []
    for i, line in enumerate(lines):
        match = SECTION_HEADING.search(line)
        if match:
            markers.append((match.group(1).upper(), i))
    chunks: dict[str, list[str]] = {}
    for index, (label, start) in enumerate(markers):
        end = markers[index + 1][1] if index + 1 < len(markers) else len(lines)
        # A section can be split by a page boundary but not by a later answer
        # appendix.  Keep only the first occurrence for a mapped A-F label.
        chunks.setdefault(label, []).extend(lines[start + 1:end])
    return chunks


def before_answer(lines: list[str]) -> list[str]:
    result = []
    for line in lines:
        if is_answer(line):
            break
        result.append(line)
    return result


def numbered_items(lines: list[str], limit: int | None = None) -> list[str]:
    """Collect numbered prompt items, joining wrapped OCR lines."""
    normalized: list[str] = []
    index = 0
    while index < len(lines):
        line = lines[index]
        if re.fullmatch(r"\s*\d+[.)]\s*", line) and index + 1 < len(lines):
            normalized.append(line.strip() + " " + lines[index + 1].strip())
            index += 2
        else:
            normalized.append(line)
            index += 1
    starts = [i for i, line in enumerate(normalized) if re.match(r"^\s*\d+[.)]\s*\S", line)]
    items: list[str] = []
    for index, start in enumerate(starts):
        end = starts[index + 1] if index + 1 < len(starts) else len(normalized)
        segment = []
        for line in normalized[start:end]:
            if is_answer(line):
                break
            segment.append(line)
        text = " ".join(segment)
        text = re.sub(r"^\s*\d+[.)]\s*", "", text)
        text = compact(text)
        if text and ENGLISH.search(text):
            items.append(text)
        if limit and len(items) >= limit:
            break
    return items


def scenario_items(lines: list[str]) -> list[str]:
    starts = [i for i, line in enumerate(lines)
             if re.match(r"^\s*[12](?:[.)]|\s+)", line) and ENGLISH.search(line)]
    items = []
    for index, start in enumerate(starts):
        end = starts[index + 1] if index + 1 < len(starts) else len(lines)
        segment = []
        for line in lines[start:end]:
            if is_answer(line):
                break
            segment.append(line)
        text = " ".join(segment)
        text = re.sub(r"^\s*[12](?:[.)]|\s+)\s*", "", text)
        text = re.sub(r"(Questions?\s*)[Il](?=\s*(?:[~–-]|:))", r"\g<1>1", text, flags=re.I)
        text = compact(text)
        if text:
            items.append(text)
    return items


def first_english_after_answer(lines: list[str]) -> str:
    for line in lines:
        line = compact(line)
        if ENGLISH.search(line) and not re.match(r"^\s*(?:隐藏解析|解析)", line, re.I):
            line = re.sub(r"^.*?\d+\s*[:：]\s*", "", line)
            if len(line) >= 8:
                return line
    return ""


def references_for_items(lines: list[str], count: int) -> list[str]:
    """Best-effort first reference answers, used only as scoring guidance."""
    refs: list[str] = []
    for index, line in enumerate(lines):
        if not is_answer(line):
            continue
        candidate = first_english_after_answer(lines[index + 1:])
        if candidate:
            refs.append(candidate)
        if len(refs) >= count:
            break
    return refs


def make_prompt(section: str, lines: list[str]) -> tuple[str, list[str], bool]:
    """Return prompt, optional references and whether generated audio is needed."""
    original = lines
    clean = clean_lines(before_answer(lines))
    if section == "A":
        items = numbered_items(clean, 2)
        return ("Directions: Read aloud the following sentences. For each sentence, you will have thirty seconds to prepare and fifteen seconds to read.\n\n" +
                "\n\n".join(f"{i + 1}. {value}" for i, value in enumerate(items)), [], False)
    if section == "B":
        # The paragraph is the prose after the clock/heading noise, not the
        # answer appendix.  Preserve sentence order while joining wrapped OCR.
        prose = " ".join(line for line in clean if not re.match(r"^\d+[.)]", line))
        return ("Directions: Read aloud the following passage. You will have one minute to prepare and thirty seconds to read.\n\n" + compact(prose), [], False)
    if section == "C":
        items = scenario_items(lines)
        return ("Directions: Ask two questions about each situation given below. At least one special question should be asked about each situation.\n\n" +
                "\n\n".join(f"{i + 1}. {value}" for i, value in enumerate(items)),
                references_for_items(lines, len(items)), False)
    if section == "D":
        # The picture itself is embedded in the scan.  Keep the printed cue;
        # the browser can still run the text prompt when a crop is unavailable.
        cue = next((line for line in clean if len(line.split()) >= 3 and not line.lower().startswith("answer")), "Describe the pictures in at least five sentences.")
        return ("Directions: You will have one minute to prepare and another minute to talk about the following pictures with at least five sentences. Begin your talk with the sentence given.\n\n" + cue,
                references_for_items(lines, 1), False)
    if section == "E":
        items = numbered_items(clean_lines(lines), 4)
        return ("Directions: In Section E, you will hear four sentences. Make quick responses to the sentences you have heard.\n\n" +
                "\n\n".join(f"{i + 1}. {value}" for i, value in enumerate(items)), references_for_items(original, len(items)), True)
    # Section F is a listen-and-speak pair of questions.  OCR contains the
    # question text and sample answers but not the source recording, so each
    # question receives a clear digital reading generated below.
    items = numbered_items(clean_lines(lines), 2)
    return ("Directions: In Section F, you will hear a short passage. After you hear the passage, answer the first question with the information you hear and the second question in your own opinion with at least three sentences.\n\n" +
            "\n\n".join(f"{i + 1}. {value}" for i, value in enumerate(items)), references_for_items(original, len(items)), True)


# Verified against printed pages 39–40 and 58–60. The scans have no embedded
# recording or transcript for the passages. Only the question cues are read.
VERIFIED_CUES = {
    ("008", "E"): [
        ("Would you please help me with the heavy box?", "With pleasure."),
        ("Where can I have my bicycle repaired?", "You can go to the repair shop over there."),
        ("Thank you for your advice.", "You're welcome."),
        ("Linda has finally got the offer.", "That's great."),
    ],
    ("008", "F"): [
        ("List two of the reasons why people choose to exchange things online.",
         "Maximize the value of the item. Protect the environment."),
        ("If possible, what do you want to trade for something else? Why?",
         "I want to use books to exchange something else because I am not interested in reading books."),
    ],
    ("013", "E"): [
        ("I haven't seen John for weeks. What's happened to him?", "He had a car accident."),
        ("How do you like the book you are reading?", "It is quite boring."),
        ("Wish you a pleasant journey!", "Thank you."),
        ("Sorry, but I really must be going now.", "OK, see you next time."),
    ],
    ("013", "F"): [
        ("When did the first official Kentucky Fried Chicken restaurant open and when did Sanders sell his company?",
         "The first official Kentucky Fried Chicken restaurant opened in nineteen fifty two. Sanders sold his company in nineteen sixty four."),
        ("What is your impression of KFC? Why?",
         "KFC is a good fast food restaurant. We are always very busy and can't spend much time waiting for our dishes in traditional restaurants. The food in KFC is served quickly, so it's very convenient for us. In addition, the waiters and waitresses are very friendly and the food is very delicious."),
    ],
}


def sha_id(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:16]


def read_bank(path: Path) -> dict:
    text = path.read_text(encoding="utf-8")
    start = text.index("=") + 1
    end = text.rfind(";")
    return json.loads(text[start:end].strip())


def write_bank(path: Path, bank: dict) -> None:
    path.write_text("window.SHANGHAI_PRACTICE_BANK = " + json.dumps(bank, ensure_ascii=False, separators=(",", ":")) + ";\n",
                    encoding="utf-8", newline="\n")


def eleven_config() -> tuple[str, str, str]:
    key = os.environ.get("ELEVEN_API_KEY", "")
    if not key and (ROOT / ".env").is_file():
        match = re.search(r"(?m)^ELEVEN_API_KEY\s*=\s*([^\r\n]+)", (ROOT / ".env").read_text(encoding="utf-8"))
        key = match.group(1).strip().strip("\"'") if match else ""
    config = (ROOT / "js/config.js").read_text(encoding="utf-8")
    voice = re.search(r"const ELEVEN_VOICE_ID = '([A-Za-z0-9]+)'", config).group(1)
    model = re.search(r"const ELEVEN_MODEL = '([A-Za-z0-9_]+)'", config).group(1)
    return key, voice, model


def generate_audio(target: Path, sentence: str, key: str, voice: str, model: str) -> None:
    if target.is_file() and target.stat().st_size > 1024:
        return
    payload = json.dumps({"text": sentence, "model_id": model, "language_code": "en"}).encode()
    request = urllib.request.Request(
        f"https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_128",
        data=payload, headers={"xi-api-key": key, "content-type": "application/json", "accept": "audio/mpeg"})
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            data = response.read()
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", "replace")[:500]
        raise RuntimeError(f"ElevenLabs HTTP {error.code}: {detail}") from None
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=target.parent, suffix=".mp3", delete=False) as handle:
        handle.write(data)
        temp = Path(handle.name)
    temp.replace(target)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--ocr", type=Path, default=ROOT / "output/speaking-pdf-ocr.json")
    parser.add_argument("--bank", type=Path, default=ROOT / "js/shanghai-practice-bank.js")
    parser.add_argument("--audio-dir", type=Path, default=ROOT / "img/listening/exams")
    parser.add_argument("--pdf-images", type=Path, default=None,
                        help="Rendered PDF page directory; used to crop Section D picture panels")
    parser.add_argument("--generate-audio", action="store_true")
    parser.add_argument("--report", type=Path, default=ROOT / "output/speaking-pdf-import.json")
    args = parser.parse_args()

    pages = json.loads(args.ocr.read_text(encoding="utf-8"))
    title_pages = [index for index, (name, lines) in enumerate(pages) if any("模拟" in line or "模擬" in line for line in lines)]
    if not title_pages:
        raise SystemExit("No mock-paper title pages found in OCR output")
    title_pages.append(len(pages))
    bank = read_bank(args.bank)
    # PDF rows are rebuilt on every run so parser improvements cannot leave a
    # stale partial row in the bank.  Preserve all non-PDF speaking rows.
    existing = {row.get("id") for row in bank.get("speaking", [])
                if not row.get("id", "").startswith("sh-pdf:speaking:")}
    imported: list[dict] = []
    audio_jobs: dict[Path, str] = {}
    for paper_index, start in enumerate(title_pages[:-1], 1):
        end = title_pages[paper_index]
        lines = [line for page in pages[start:end] for line in page[1]]
        title_line = next((line for line in lines if "模拟" in line or "模擬" in line), "")
        number_match = re.search(r"(\d{3})", title_line)
        paper_number = number_match.group(1) if number_match else f"{paper_index:03d}"
        paper_title = f"口语试卷 PDF · 模拟 {paper_number}"
        chunks = section_chunks(lines)
        # The PDF uses I.A-D for speaking and II.A-B for listening-speaking.
        # The second A/B section is renamed E/F to form a complete paper.
        if "E" not in chunks and "A" in chunks:
            all_markers = [(m.group(1).upper(), i) for i, line in enumerate(lines) if (m := SECTION_HEADING.search(line))]
            # The same label occurs twice. Split on the second occurrences.
            grouped: dict[str, list[list[str]]] = {}
            for idx, (label, pos) in enumerate(all_markers):
                end_pos = all_markers[idx + 1][1] if idx + 1 < len(all_markers) else len(lines)
                grouped.setdefault(label, []).append(lines[pos + 1:end_pos])
            for label, mapped in (("A", "A"), ("B", "B"), ("C", "C"), ("D", "D")):
                if len(grouped.get(label, [])) >= 1:
                    chunks[mapped] = grouped[label][0]
            if len(grouped.get("A", [])) >= 2:
                chunks["E"] = grouped["A"][1]
            if len(grouped.get("B", [])) >= 2:
                chunks["F"] = grouped["B"][1]
        for section in "ABCDEF":
            if section not in chunks:
                continue
            prompt, references, needs_audio = make_prompt(section, chunks[section])
            if paper_number == "013" and section == "A":
                prompt = ("Directions: Read aloud the following sentences. For each sentence, you will have thirty seconds to prepare and fifteen seconds to read.\n\n"
                          "1. In the past six years, Rob William's abilities improved dramatically.\n\n"
                          "2. Social workers at the hospital referred Clark to Nurses for Newborns, a home-visiting program that tracks the health of the baby and supports the mom.")
            previous_prompt = prompt
            verified = VERIFIED_CUES.get((paper_number, section))
            if verified:
                prompt = prompt.split("\n\n", 1)[0] + "\n\n" + "\n\n".join(
                    f"{i}. {cue}" for i, (cue, _) in enumerate(verified, 1))
                references = [answer for _, answer in verified]
            image_name = sha_id(paper_title + ":D") + ".png"
            image_path = ROOT / "img/exam-assets" / image_name
            if section == "D" and args.pdf_images:
                source_page = args.pdf_images / f"page-{start + 2:02d}.png"
                if source_page.is_file():
                    image_path.parent.mkdir(parents=True, exist_ok=True)
                    with Image.open(source_page) as source:
                        width, height = source.size
                        # The printed D prompt is consistently in the lower
                        # half of each rendered page; retain the complete
                        # four-panel picture with a small margin.
                        crop = source.crop((max(0, int(width * .08)), int(height * .42),
                                            min(width, int(width * .94)), int(height * .86)))
                        crop.save(image_path, optimize=True)
            if section == "D" and image_path.is_file():
                prompt += f"\n\n[[exam-image:{image_name}]]"
            if not prompt or prompt.count(" ") < 4:
                continue
            row_id = "sh-pdf:speaking:" + sha_id(paper_title + ":" + section + ":" + prompt)
            task_ids = None
            # Retain history for published prompts whose content/identity survives OCR corrections.
            previous_id = "sh-pdf:speaking:" + sha_id(paper_title + ":" + section + ":" + previous_prompt)
            if (paper_number, section) == ("008", "E"):
                row_id = previous_id
            elif (paper_number, section) == ("013", "E"):
                task_ids = [row_id + ":1", *(previous_id + f":{i}" for i in range(1, 4))]
            elif (paper_number, section) == ("013", "F"):
                task_ids = [previous_id, row_id + ":2"]
            if row_id in existing:
                continue
            recordings = []
            if needs_audio:
                body = prompt.split("\n\n", 1)[1] if "\n\n" in prompt else prompt
                items = numbered_items(body.split("\n\n"), 4)
                for idx, item in enumerate(items, 1):
                    filename = f"eleven-pdf-{sha_id(paper_title + ':' + section + ':' + item)}.mp3"
                    relative = "img/listening/exams/" + filename
                    recordings.append({"label": f"原题数字口播 · {idx}", "file": relative, "provider": "elevenlabs"})
                    audio_jobs[args.audio_dir / filename] = item
            imported.append({
                "year": 2026, "sourceType": "speaking-pdf", "category": "口语试卷 PDF",
                "paperTitle": paper_title, "id": row_id, "prompt": prompt,
                "detail": "扫描版口语试卷 · Section " + section,
                "speakingSection": section, "speakingPart": "PDF",
                "needsPromptAudio": needs_audio, "recordings": recordings,
                "references": references,
                "title": paper_title + " · Section " + section,
                "origin": "口语试卷.pdf",
                **({"taskIds": task_ids} if task_ids else {})
            })
    if args.generate_audio and audio_jobs:
        key, voice, model = eleven_config()
        if not key:
            raise SystemExit("ELEVEN_API_KEY is not configured")
        for target, sentence in audio_jobs.items():
            print("Generating", target.name, flush=True)
            generate_audio(target, sentence, key, voice, model)
    bank["speaking"] = [row for row in bank.get("speaking", []) if not row.get("id", "").startswith("sh-pdf:speaking:")] + imported
    write_bank(args.bank, bank)
    report = {"papers": len(title_pages) - 1, "rows": len(imported), "audioJobs": len(audio_jobs),
              "missingOriginalPassages": sum(row["speakingSection"] == "F" for row in imported),
              "bySection": {section: sum(row["speakingSection"] == section for row in imported) for section in "ABCDEF"}}
    args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
