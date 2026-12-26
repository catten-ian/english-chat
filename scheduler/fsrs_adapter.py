"""Compatibility boundary for FSRS-7 calculations in the Node worker."""

from __future__ import annotations

import json
import os
import queue
import subprocess
import threading
import uuid
from datetime import datetime, timezone
from enum import IntEnum
from pathlib import Path
from types import SimpleNamespace
from typing import Any


FSRS_PARAMETERS_VERSION = "ts-fsrs-6.0.1-fsrs-7-default-v1"


class Rating(IntEnum):
    Again = 1
    Hard = 2
    Good = 3
    Easy = 4


class State(IntEnum):
    New = 0
    Learning = 1
    Review = 2
    Relearning = 3


RATING_NAMES = {"again": Rating.Again, "hard": Rating.Hard,
                "good": Rating.Good, "easy": Rating.Easy}
STATE_NAMES = {State.New: "new", State.Learning: "learning",
               State.Review: "review", State.Relearning: "relearning"}


def utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0)


def parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ValueError("timestamps must include a timezone")
    return parsed.astimezone(timezone.utc)


def format_time(value: datetime) -> str:
    return value.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def rating_from_value(value: Any) -> Rating:
    if isinstance(value, str):
        key = value.strip().lower()
        if key in RATING_NAMES:
            return RATING_NAMES[key]
        try:
            value = int(value)
        except ValueError as exc:
            raise ValueError("rating must be again, hard, good, easy or 1..4") from exc
    try:
        return Rating(int(value))
    except (TypeError, ValueError) as exc:
        raise ValueError("rating must be again, hard, good, easy or 1..4") from exc


class _NodeFsrsWorker:
    def __init__(self) -> None:
        root = Path(__file__).resolve().parent.parent
        script = Path(__file__).with_name("fsrs-node-worker.cjs")
        self.process = subprocess.Popen(
            [os.environ.get("AI_EN_NODE", "node"), str(script)],
            cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, text=True, encoding="utf-8", bufsize=1,
        )
        self.responses: queue.Queue[dict[str, Any] | None] = queue.Queue()
        self.lock = threading.Lock()
        self.reader = threading.Thread(target=self._read, daemon=True, name="fsrs-node-reader")
        self.reader.start()

    def _read(self) -> None:
        assert self.process.stdout is not None
        for line in self.process.stdout:
            try:
                self.responses.put(json.loads(line))
            except ValueError:
                self.responses.put({"error": "Node FSRS worker returned invalid JSON"})
        self.responses.put(None)

    def call(self, operation: str, **payload: Any) -> dict[str, Any]:
        with self.lock:
            if self.process.poll() is not None or self.process.stdin is None:
                raise RuntimeError("Node FSRS-7 worker is not running")
            request_id = uuid.uuid4().hex
            message = {"id": request_id, "op": operation, **payload}
            self.process.stdin.write(json.dumps(message, separators=(",", ":")) + "\n")
            self.process.stdin.flush()
            try:
                response = self.responses.get(timeout=10)
            except queue.Empty as exc:
                raise RuntimeError("Node FSRS-7 worker timed out") from exc
            if response is None:
                raise RuntimeError("Node FSRS-7 worker exited unexpectedly")
            if response.get("id") != request_id:
                raise RuntimeError("Node FSRS-7 worker response was out of sequence")
            if response.get("error"):
                raise RuntimeError(response["error"])
            return response["result"]


_WORKER: _NodeFsrsWorker | None = None
_WORKER_GUARD = threading.Lock()


def _worker() -> _NodeFsrsWorker:
    global _WORKER
    with _WORKER_GUARD:
        if _WORKER is None or _WORKER.process.poll() is not None:
            _WORKER = _NodeFsrsWorker()
        return _WORKER


def card_from_row(row: Any) -> dict[str, Any]:
    keys = set(row.keys())
    stability = float(row["stability"])
    return {
        "card_id": str(row["id"]),
        "due_at": row["due_at"],
        "stability_fast": float(row["stability_fast"]) if "stability_fast" in keys else stability,
        "stability": stability,
        "difficulty": float(row["difficulty"]),
        "elapsed_days": int(row["elapsed_days"]),
        "scheduled_days": int(row["scheduled_days"]),
        "learning_step": int(row["learning_step"]) if "learning_step" in keys else 0,
        "reps": int(row["reps"]),
        "lapses": int(row["lapses"]),
        "state": State(int(row["state"])),
        "last_review_at": row["last_review_at"],
    }


def card_values(card: dict[str, Any]) -> dict[str, Any]:
    return {
        "state": int(card["state"]),
        "due_at": card["due_at"],
        "stability_fast": float(card.get("stability_fast", card.get("stability", 0))),
        "fsrs7_state_status": "native",
        "stability": float(card["stability"]),
        "difficulty": float(card["difficulty"]),
        "elapsed_days": int(card["elapsed_days"]),
        "scheduled_days": int(card["scheduled_days"]),
        "learning_step": int(card.get("learning_step", 0)),
        "reps": int(card["reps"]),
        "lapses": int(card["lapses"]),
        "last_review_at": card["last_review_at"],
    }


def _as_namespace(value: dict[str, Any]) -> SimpleNamespace:
    return SimpleNamespace(**value)


class _Scheduler:
    def repeat(self, card: dict[str, Any], at: datetime) -> dict[Rating, Any]:
        result = _worker().call("preview", card=card, now=format_time(at))
        options = {}
        for name, value in result["options"].items():
            rating = RATING_NAMES[name]
            preview_card = dict(value["card"])
            preview_card["due"] = parse_time(preview_card["due_at"])
            item = {**value, "card": _as_namespace(preview_card)}
            options[rating] = _as_namespace(item)
        return options

    def review_card(self, card: dict[str, Any], rating: Rating, at: datetime) -> tuple[dict[str, Any], Any]:
        result = _worker().call("review", card=card, rating=rating_name(rating), now=format_time(at))
        log = dict(result["revlog"])
        log["review"] = parse_time(log.pop("review"))
        return result["card"], _as_namespace(log)


def make_scheduler() -> _Scheduler:
    return _Scheduler()


def replay_memory_state(card_id: str, reviews: list[dict[str, Any]]) -> tuple[dict[str, Any], int]:
    result = _worker().call("replay", card_id=card_id, reviews=reviews)
    return result["card"], int(result["review_count"])


def rating_name(rating: Rating) -> str:
    return Rating(rating).name.lower()


def state_name(state: State) -> str:
    return STATE_NAMES[State(state)]
