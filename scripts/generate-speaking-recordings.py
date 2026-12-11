"""Fill missing quick-response recordings using the exact exam transcript."""
import argparse
import json
import os
import re
import runpy
import subprocess
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IMPORT = runpy.run_path(str(ROOT / "scripts/build-shanghai-practice-bank.py"))


def generate(sentences):
    key = os.environ.get("ELEVEN_API_KEY", "")
    if not key and (ROOT / ".env").is_file():
        match = re.search(r"(?m)^ELEVEN_API_KEY\s*=\s*([^\r\n]+)", (ROOT / ".env").read_text(encoding="utf-8"))
        key = match[1].strip().strip("\"'") if match else ""
    if not key:
        raise SystemExit("ELEVEN_API_KEY is not configured")
    config = (ROOT / "js/config.js").read_text(encoding="utf-8")
    voice = re.search(r"const ELEVEN_VOICE_ID = '([A-Za-z0-9]+)'", config)[1]
    model = re.search(r"const ELEVEN_MODEL = '([A-Za-z0-9_]+)'", config)[1]
    for target, sentence in sentences.items():
        if target.is_file() and target.stat().st_size > 1024:
            continue
        payload = json.dumps({"text": sentence, "model_id": model, "language_code": "en"}).encode()
        request = urllib.request.Request(
            f"https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_128",
            data=payload, headers={"xi-api-key": key, "content-type": "application/json", "accept": "audio/mpeg"})
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                if response.headers.get_content_type() != "audio/mpeg":
                    raise SystemExit("ElevenLabs response is not MP3 audio")
                data = response.read()
        except urllib.error.HTTPError as error:
            detail = json.loads(error.read()).get("detail", {})
            status = detail.get("status", "") if isinstance(detail, dict) else ""
            raise SystemExit(f"ElevenLabs HTTP {error.code} {status}") from None
        with tempfile.NamedTemporaryFile(dir=target.parent, suffix=".mp3", delete=False) as pending:
            pending.write(data)
        path = Path(pending.name)
        try:
            subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(path), "-f", "null", "-"],
                           check=True, capture_output=True)
            path.replace(target)
        finally:
            path.unlink(missing_ok=True)
        print(f"Generated {target.name} ({len(data)} bytes)", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--generate", action="store_true", help="Request ElevenLabs audio for missing files")
    args = parser.parse_args()
    bank_file = ROOT / "js/shanghai-practice-bank.js"
    text = bank_file.read_text(encoding="utf-8")
    bank = json.loads(text.split(" = ", 1)[1].rstrip(";\n"))
    tasks = {}
    for row in bank["speaking"]:
        if not row.get("needsPromptAudio") or row.get("recordings"):
            continue
        lines = IMPORT["paragraphs"]((IMPORT["SUMMARY"]["ROOT"] / row["origin"]).read_bytes())
        source = next((item for item in IMPORT["speaking_exercises"](lines)
                       if (item["speakingPart"], item["speakingSection"]) ==
                          (row["speakingPart"], row["speakingSection"])), None)
        if not source or source["prompt"] != row["prompt"]:
            raise SystemExit(f"Could not verify transcript for {row['title']}")
        entries = IMPORT["speaking_tts_entries"](source)
        if not entries:
            raise SystemExit(f"Could not split the four original sentences for {row['title']}")
        for recording, sentence in entries:
            tasks[ROOT / recording["file"]] = sentence
        row["recordings"] = [recording for recording, _ in entries]
        print(f"{row['title']} — {len(entries)} sentences")
    if not tasks:
        return
    if args.generate:
        generate(tasks)
    if not all(file.is_file() and file.stat().st_size > 1024 for file in tasks):
        raise SystemExit("Some recordings still need to be generated")
    pending = bank_file.with_suffix(".js.pending")
    pending.write_text("window.SHANGHAI_PRACTICE_BANK = " +
                       json.dumps(bank, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    pending.replace(bank_file)


if __name__ == "__main__":
    main()
