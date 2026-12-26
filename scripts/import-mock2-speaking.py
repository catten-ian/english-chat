#!/usr/bin/env python3
"""Stage the Shanghai 2025/26 second-mock oral papers without rewriting the bank.

Run with --source <english> --out <staging directory>.  Merge speaking.json into
the speaking list and copy img/ with the matching written/listening import.
The importer only reads local files. An optional generated-voices.json can
associate reviewed synthetic recordings with the exact printed prompts.
"""
from __future__ import annotations

import argparse
import hashlib
import itertools
import json
import re
import runpy
import subprocess
from pathlib import Path

BASE = runpy.run_path(str(Path(__file__).with_name("build-shanghai-practice-bank.py")))
FOLDER = "2012-2026年【英语二模】"
# These editions mix answer keys, dialogue, page decorations, and real pictures
# inline. Guard the reviewed paragraph maps and media boundaries against drift.
SOURCES = {
    "奉贤": ("奉贤区2025.4二模 奉贤区二模听说.docx",
           "24bb67dbaf3198d8bd7efe465f0a3fb60b1306c7934d795ff71fe8434bc92ced"),
    "闵行": ("闵行二模2024B 2025年上海市闵行区二模英语试卷（听说部分）.docx",
           "2e898599838da84b77751d1e61f9c73f6c62316973ac8d1036bacfffb57d3ca6"),
    "松江": ("精品解析：2025届上海市松江区高三下学期二模英语试卷（原卷版）.docx",
           "d10bbf3369e70ef61576168a6d54fba06bc661d3c04a4bb7af26ce6384ce1674"),
    "徐汇": ("2025-2026学年徐汇区二模听说能力诊断卷.docx",
           "4c5ab130af6f09cd55a34aaa21c8c746320ce60e45b8895084e41b920f78a348"),
}
FIGURES = {"奉贤": "af4013950b6c2693.jpeg", "闵行": "db53b5cbefc2b34d.jpeg", "徐汇": "5f55da95e1a5a29d.png"}
XUHUI_VIDEO_HASH = "a30c23f8c3d2f31f7a43e7defd4a5356f54613e4ebd47ce008ceaf113b381bca"
# Seconds on the original Xuhui screen capture. Each cut is in a quiet gap;
# omit the desktop, breaks, answer cues and recording intervals. F includes
# both readings in the original order, followed by a separate question clip.
XUHUI_AUDIO = {
    "A": (1524.1, 1546.0), "B": (1653.5, 1666.4), "C": (1771.2, 1784.8),
    "C1": (1785.4, 1802.0), "C2": (1826.5, 1840.55),
    "D": (1874.6, 1890.2), "D1": (1890.45, 1896.0),
    "E": (2030.4, 2047.0), "E1": (2047.5, 2053.4), "E2": (2063.4, 2068.6),
    "E3": (2079.4, 2086.9), "E4": (2096.95, 2104.8),
    "F": (2124.6, 2159.8), "passage": (2160.1, 2466.2),
    "F1": (2466.8, 2475.7), "F2": (2539.8, 2553.25),
}
# On-screen rectangles exclude all candidate details, desktop and timers.
# Pad only a few silent boundary frames at the start/end of directions when
# the screen capture switches layout; keep all of the speaker's audio.
XUHUI_VIDEO = {
    # source start, first visible frame, last visible frame, source end
    "A": (1528.30, 1528.65, 1545.75, 1546.00),
    "B": (1653.65, 1654.00, 1666.00, 1666.25),
    "C": (1771.25, 1771.65, 1784.80, 1784.80),
    "D": (1874.75, 1875.10, 1889.90, 1890.05),
    "E": (2030.55, 2030.95, 2046.80, 2047.00),
    "F": (2124.65, 2125.00, 2159.70, 2159.95),
    "E1": (2047.15, 2047.15, 2053.65, 2053.65),
    "E2": (2063.15, 2063.15, 2069.00, 2069.00),
    "E3": (2079.35, 2079.35, 2087.50, 2087.50),
    "E4": (2097.10, 2097.10, 2105.25, 2105.25),
}
XUHUI_FRAMES = [(1892, "520:372:148:48"), (1908, "400:338:206:62"), (1913, "380:340:216:62"),
                (1918, "404:342:208:58"), (1923, "392:344:212:58")]
TIMINGS = {"A": (30, 15), "B": (60, 30), "C": (0, 20), "D": (60, 60), "E": (0, 5)}
KINDS = {"A": "sentence", "B": "paragraph", "C": "scenario", "D": "picture", "E": "scenario",
         # F1 asks for named information, not a free retelling. A topic task
         # with Section F and the :1 suffix selects the semi-open scorer.
         "F": "topic"}


def check_source(path, expected):
    with path.open("rb") as f:
        actual = hashlib.file_digest(f, "sha256").hexdigest()
    if actual != expected:
        raise ValueError(f"Source edition changed; verify the text and timing before reimporting: {path}")


def original_audio(video, out):
    check_source(video, XUHUI_VIDEO_HASH)
    tracks = {}
    for key, (start, end) in XUHUI_AUDIO.items():
        token = BASE["digest"](f"{XUHUI_VIDEO_HASH}:{start}:{end}:mp3-96k-mono-v1")
        file = f"img/listening/exams/{token}.mp3"
        dest = out / file
        dest.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-ss", str(start), "-i", str(video),
                        "-t", f"{end-start:.3f}", "-vn", "-map_metadata", "-1", "-ac", "1",
                        "-codec:a", "libmp3lame", "-b:a", "96k", str(dest)], check=True)
        if dest.stat().st_size < 1024:
            raise ValueError(f"Missing sound for {key} in {video}")
        label = "短文两遍" if key == "passage" else key + (" 指令" if len(key) == 1 else " 题目")
        tracks[key] = {"file": file, "label": "原卷录音 · " + label}
    return tracks


def original_visuals(video, out):
    target = out / "img/exam-assets"
    target.mkdir(parents=True, exist_ok=True)
    videos, figures = {}, []
    for key, (start, first, last, end) in XUHUI_VIDEO.items():
        crop = "432:326:194:90" if len(key) == 1 else "420:238:200:104"
        token = BASE["digest"](f"{XUHUI_VIDEO_HASH}:{key}:{XUHUI_VIDEO[key]}:{crop}:video-v1")
        name = f"{token}.mp4"
        filters = (f"crop={crop},trim=start={first-start:.2f}:end={last-start:.2f},setpts=PTS-STARTPTS,"
                   f"tpad=start_mode=clone:start_duration={first-start:.2f}:stop_mode=clone:stop_duration={end-last:.2f}")
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-ss", str(start), "-i", str(video),
                        "-t", f"{end-start:.2f}", "-vf", filters, "-map_metadata", "-1", "-c:v", "libx264",
                        "-crf", "20", "-pix_fmt", "yuv420p", "-threads", "3", "-c:a", "aac", "-b:a", "96k",
                        "-movflags", "+faststart", str(target / name)], check=True)
        videos[key] = "img/exam-assets/" + name
    for time, crop in XUHUI_FRAMES:
        image = subprocess.check_output(["ffmpeg", "-nostdin", "-v", "error", "-ss", str(time), "-i", str(video),
                                         "-frames:v", "1", "-vf", "crop=" + crop, "-c:v", "png", "-f", "image2pipe", "-"])
        name = hashlib.sha256(image).hexdigest()[:16] + ".png"
        (target / name).write_bytes(image)
        figures.append("img/exam-assets/" + name)
    return videos, figures


def pair_answers(*parts):
    """Build complete two-item responses using only printed answer fragments.

    Alternatives for one point must never count as two distinct points.
    """
    return [" ".join(pair) for groups in itertools.combinations(parts, 2)
            for pair in itertools.product(*(part.split(" / ") for part in groups))]


def paper_contents(district, lines):
    def text(first, last=None):
        return BASE["compact"](" ".join(lines[first:(last or first)+1]))

    def item(first, last=None):
        s = text(first, last).removesuffix("参考答案:").removesuffix("Questions 3~4").strip()
        return re.sub(r"^(?:\d+\.|\(\d+\)|Questions \d~\d:|→)\s*", "", s)

    # Section, directions, [(prompt, complete reference answers)], F passage.
    # A/B use the exact reading prompt as the scoring text.
    if district == "奉贤":
        yield "A", text(197, 198), [(item(199), []), (item(200, 201), [])], ""
        yield "B", text(203, 204), [(text(205, 212), [])], ""
        yield "C", text(218, 219), [
            (item(220, 221), pair_answers(item(223, 224), item(225, 226))),
            (item(227, 228), pair_answers(item(230), item(231), item(232)))], ""
        yield "D", text(234, 235), [(text(236), [])], ""
        yield "E", text(243, 244), [(item(i), [item(i+5)]) for i in range(245, 249)], ""
        yield "F", text(255, 260), [
            (item(280), pair_answers(item(282), item(283), item(288, 289))),
            (item(290), [])], "\n\n".join([text(261, 267), text(268, 277)])
    elif district == "闵行":
        yield "A", text(228, 229), [(item(230), []), (item(231, 232), [])], ""
        yield "B", text(234, 235), [(text(236, 242), [])], ""
        yield "C", text(244, 245), [
            (item(246, 247), pair_answers(item(252), item(253))),
            (item(248, 249), pair_answers(item(254), item(255)))], ""
        yield "D", text(257, 258), [(text(259), [])], ""
        yield "E", text(269, 270), [(item(i, j), [item(276+n)]) for n, (i, j) in
                                   enumerate([(271, 271), (272, 273), (274, 274), (275, 275)])], ""
        yield "F", text(281, 286), [
            (item(315), pair_answers(item(317, 318), item(319), item(320, 321))),
            (item(322), [])], "\n\n".join([text(295, 300), text(301, 305), text(306, 310), text(311, 312)])
    elif district == "松江":
        yield "A", text(108), [(item(109), []), (item(110), [])], ""
        yield "B", text(112), [(text(113), [])], ""
        yield "C", text(115), [(item(116), []), (item(117), [])], ""
        # The original and annotated Word editions both end the oral section
        # with the D starter, but do not include the referenced illustration.
    elif district == "徐汇":
        yield "A", text(153), [(item(154), []), (item(155), [])], ""
        yield "B", text(157), [(text(158), [])], ""
        yield "C", text(160), [(text(i), [item(j).replace("?/ ", "? ")]) for i, j in [(162, 166), (164, 167)]], ""
        yield "D", text(169), [(text(170), [text(174), text(176, 177)])], ""
        yield "E", text(180), [(item(i), [item(i+1)]) for i in range(181, 188, 2)], ""
        yield "F", text(190), [(item(192), [text(202)]), (item(193), [text(205), text(207)])], "\n\n".join(lines[195:199])


def task_audio(tracks, section, index, scenario, passage):
    key = section + str(index)
    if tracks:
        return ([tracks["passage"]] if section == "F" and index == 1 else []) + ([tracks[key]] if key in tracks else [])
    if section not in ("E", "F"):
        return []
    # Only the original stimulus is voiced. No synthetic file is claimed as
    # a recording, and no reference answers are sent to the speech service.
    texts = ([passage, passage] if section == "F" and index == 1 else []) + [scenario]
    return [{"label": "原卷文字 · 合成朗读", "provider": "elevenlabs", "ttsText": t} for t in texts]


def attach_generated_voices(rows, out):
    manifest = out / "generated-voices.json"
    if not manifest.exists():
        return
    voices = json.loads(manifest.read_text(encoding="utf-8"))
    required = {clip["ttsText"] for row in rows if row["practiceOnly"]
                for task in row["timedTasks"] for clip in task["audio"] if clip.get("ttsText")}
    if voices.keys() - required:
        raise ValueError("A generated voice is not keyed by an exact printed prompt")
    for row in rows:
        if not row["practiceOnly"]:
            continue
        recordings = {}
        for task in row["timedTasks"]:
            for clip in task["audio"]:
                voice = voices.get(clip.get("ttsText"))
                if not voice:
                    continue
                for key in ("file", "provider", "voice"):
                    if not isinstance(voice.get(key), str) or not voice[key].strip():
                        raise ValueError(f"Missing generated-voice provenance for {task['id']}: {key}")
                clip.update(file=voice["file"], provider=voice["provider"], voice=voice["voice"])
                recordings[clip["file"]] = clip
                if task["section"] == "F" and clip["ttsText"] == task.get("transcript"):
                    task["reportPassage"] = clip["file"]
        if recordings:
            row["recordings"] = list(recordings.values())
    # F2 report review may also need the source passage from its group.
    for row in rows:
        first = row["timedTasks"][0]
        if row["practiceOnly"] and first["section"] == "F" and first.get("reportPassage"):
            for task in row["timedTasks"][1:]:
                task["reportPassage"] = first["reportPassage"]


def build_speaking(source, out):
    source, out = Path(source), Path(out)
    root = source if source.name == FOLDER else source / FOLDER
    rows, report, seen = [], [], set()
    for district, (filename, signature) in SOURCES.items():
        paths = list(root.rglob(filename))
        if len(paths) != 1:
            raise ValueError(f"Expected exactly one original: {filename} ({len(paths)} matches)")
        path = paths[0]
        check_source(path, signature)
        year = 2026 if district == "徐汇" else 2025
        meta = BASE["paper_metadata"](filename, "mock2", year)
        origin = path.relative_to(root.parent).as_posix()
        images = {}
        lines = BASE["paragraphs"](path.read_bytes(), images)
        tracks = original_audio(path.parent / "听力.mp4", out) if district == "徐汇" else {}
        paper = {"paperTitle": meta["paperTitle"], "origin": origin, "sha256": signature, "sections": {},
                 "noReference": [], "practiceOnly": not tracks}
        if tracks:
            videos, figures = original_visuals(path.parent / "听力.mp4", out)
            paper.update(video=(path.parent / "听力.mp4").relative_to(root.parent).as_posix(),
                         videoSha256=XUHUI_VIDEO_HASH, ranges=XUHUI_AUDIO, videoRanges=XUHUI_VIDEO,
                         storyFrames=XUHUI_FRAMES)
        elif district == "松江":
            paper.update(omitted={"D": "两版原卷缺图，原始引句为 " + lines[120], "E/F": "未附听说部分。"})
        else:
            paper.update(voice="E/F 为原卷文字，分项练习时按需合成。")
        for section, directions, contents, passage in paper_contents(district, lines):
            part = ("I" if year == 2026 else "II") + ("I" if section in "EF" else "")
            printed = {"E": "A", "F": "B"}.get(section, section)
            title = f'{meta["paperTitle"]} · {part} Section {section}'
            if section == "D":
                figure = FIGURES[district]
                dest = out / "img/exam-assets" / figure
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(images[figure])
                contents = [(contents[0][0] + f"\n\n[[exam-image:{figure}]]", contents[0][1])]
                paper["figure"] = figure
            prompt = "\n\n".join([directions] + [(f"{i}. " if len(contents) > 1 else "") + p
                                                  for i, (p, _) in enumerate(contents, 1)])
            if not directions.startswith("Directions:") or "参考答案" in prompt or "→" in prompt:
                raise ValueError(f"Invalid question/answer boundary in {title}")
            row_id = "sh-exam:speaking:" + BASE["digest"](re.sub(r"[^\w]+", "", prompt.casefold()))
            if row_id in seen:
                raise ValueError(f"Duplicate section {title}")
            seen.add(row_id)
            tasks = []
            for i, (scenario, refs) in enumerate(contents, 1):
                if section in "AB":
                    refs = [scenario]
                if not refs:
                    paper["noReference"].append(section + str(i))
                prepare, duration = TIMINGS.get(section, (30, 30) if i == 1 else (60, 60))
                task = {
                    "id": row_id if len(contents) == 1 else f"{row_id}:{i}", "groupId": row_id,
                    "source": meta["paperTitle"], "label": f"第 {i} 小题", "title": f"{title} · 第 {i} 小题",
                    "scenario": scenario, "directions": directions, "kind": KINDS[section],
                    "part": part, "section": section, "prepare": prepare, "duration": duration,
                    "intro": tracks.get(section) if i == 1 else None,
                    "audio": task_audio(tracks, section, i, scenario, passage),
                    "references": refs, "referenceAnswers": refs, "hidePrompt": section == "E",
                    "needsAudio": section == "E" or (section == "F" and i == 1),
                }
                if passage:
                    task["transcript"] = passage
                    if tracks:
                        task["reportPassage"] = tracks["passage"]["file"]
                if tracks:
                    # Teacher's DOCX uses I A–D / II A–B. The same original
                    # screen recording labels the six oral sections II A–F.
                    task["examPart"] = "II"
                    if i == 1:
                        task.update(introVideo=videos[section], introVideoHasDuration=True)
                        if section == "A":
                            task["examOpening"] = {"file": tracks["A"]["file"], "end": 3.8}
                    if section == "C":
                        task["promptHeading"] = f"Questions {2*i-1}~{2*i}: "
                    elif section == "D":
                        task["examFigures"] = figures
                    elif section == "E":
                        task["promptVideo"] = videos[f"E{i}"]
                tasks.append(task)
            recordings = [clip for task in tasks for clip in [task["intro"], *task["audio"]]
                          if clip and clip.get("file")]
            rows.append({**meta, "origin": origin, "id": row_id, "title": title, "prompt": prompt,
                         "speakingSection": section, "speakingPart": part, "sourceSection": printed,
                         "detail": f"听说原卷 · {part} Section {printed}", "practiceOnly": not tracks,
                         "needsPromptAudio": any(t["needsAudio"] for t in tasks),
                         "recordings": recordings, "timedTasks": tasks})
            paper["sections"][section] = len(tasks)
        report.append(paper)
    rows.sort(key=lambda row: (-row["year"], row["title"]))
    out.mkdir(parents=True, exist_ok=True)
    attach_generated_voices(rows, out)
    for paper in report:
        generated = {clip["file"] for row in rows if row["paperTitle"] == paper["paperTitle"]
                     for clip in row["recordings"] if clip.get("ttsText")}
        if generated:
            paper["generatedRecordings"] = len(generated)
            paper["voice"] = "E/F 按原卷文字合成，分项练习时播放。"
    for file, data in (("speaking.json", rows), ("speaking-report.json", report)):
        (out / file).write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    staged = build_speaking(args.source, args.out)
    print(json.dumps({"groups": len(staged), "tasks": sum(len(row["timedTasks"]) for row in staged),
                      "originalAudio": sum(not clip.get("ttsText") for row in staged for clip in row["recordings"]),
                      "generatedAudio": sum(bool(clip.get("ttsText")) for row in staged for clip in row["recordings"])}))
