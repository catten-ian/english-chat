"""Small localhost-only HTTP wrapper for the scheduler service."""

from __future__ import annotations

import json
import os
import re
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

from .service import Conflict, NotFound, SchedulerError, SchedulerService
from .sharding import ShardRouter
from .fsrs_adapter import FSRS_PARAMETERS_VERSION
from .apkg import export_package, import_package
from .official_apkg import export_package as export_official_package, import_package as import_official_package


class SchedulerHandler(BaseHTTPRequestHandler):
    service: SchedulerService
    shared_secret: str
    MAX_BODY = 2 * 1024 * 1024
    CARD_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,127}$")

    def _json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def _error(self, exc: Exception) -> None:
        status = getattr(exc, "status", 400)
        code = getattr(exc, "code", "invalid_request")
        self._json(status, {"error": code, "message": str(exc)})

    def _authorized(self) -> bool:
        return bool(self.shared_secret) and self.headers.get("X-Scheduler-Secret", "") == self.shared_secret

    def _body(self) -> dict:
        raw_length = self.headers.get("Content-Length")
        try:
            length = int(raw_length or "0")
        except ValueError as exc:
            raise SchedulerError("invalid content length") from exc
        if length < 0 or length > self.MAX_BODY:
            raise SchedulerError("request body too large")
        try:
            parsed = json.loads(self.rfile.read(length) or b"{}")
        except (ValueError, UnicodeDecodeError) as exc:
            raise SchedulerError("invalid json") from exc
        if not isinstance(parsed, dict):
            raise SchedulerError("request must be a JSON object")
        return parsed

    def _user(self, body: dict) -> str:
        # user_id is provided by the trusted application gateway, never the browser.
        return self.headers.get("X-Scheduler-User", "")

    def _require_user(self, body: dict) -> str:
        user_id = self._user(body)
        if not user_id:
            raise SchedulerError("trusted user context is required")
        return user_id

    def _card_id(self, path: str) -> str:
        card_id = path[len("/v1/cards/"):-len("/answer")]
        if not self.CARD_ID_RE.fullmatch(card_id):
            raise SchedulerError("invalid card_id")
        return card_id

    def handle_one_request(self) -> None:
        try:
            super().handle_one_request()
        finally:
            self.service.release_thread_connection()

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            payload = {"ok": True, "scheduler_version": self.service.version,
                "schema_version": 2, "data_version": self.service.data_version,
                             "fsrs_parameters_version": FSRS_PARAMETERS_VERSION,
                             "storage_mode": self.service.storage_mode,
                             "scaling_status": self.service.scaling_status}
            if hasattr(self.service, "health_metadata"):
                payload.update(self.service.health_metadata())
            self._json(200, payload)
            return
        if not self._authorized():
            self._json(401, {"error": "unauthorized"})
            return
        if parsed.path == "/v1/decks":
            try:
                self._json(200, self.service.list_decks(self._require_user({})))
            except SchedulerError as exc:
                self._json(exc.status, {"error": exc.code, "message": str(exc)})
            return
        if parsed.path == "/v1/export":
            try:
                self._json(200, self.service.export_snapshot(self._require_user({})))
            except SchedulerError as exc:
                self._json(exc.status, {"error": exc.code, "message": str(exc)})
            return
        if parsed.path == "/v1/export/apkg":
            try:
                snapshot = self.service.export_snapshot(self._require_user({}))
                self._json(200, {"format": "native-anki-apkg-v1", "data_version": self.service.data_version,
                                 "package_base64": base64.b64encode(export_package(snapshot["data"])).decode("ascii")})
            except (SchedulerError, ValueError, TypeError) as exc:
                # ValueError/TypeError do not expose scheduler-specific status
                # attributes; route all packaging failures through the same
                # safe JSON error formatter used by POST requests.
                self._error(exc)
            return
        if parsed.path == "/v1/export/official-apkg":
            try:
                snapshot = self.service.export_snapshot(self._require_user({}))
                self._json(200, {"format": "anki-apkg-v1", "data_version": self.service.data_version,
                                 "package_base64": base64.b64encode(export_official_package(snapshot["data"])).decode("ascii")})
            except (SchedulerError, ValueError, TypeError) as exc:
                self._error(exc)
            return
        self._json(404, {"error": "not_found"})

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self.send_header("Allow", "GET, POST, OPTIONS")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

    def do_POST(self) -> None:  # noqa: N802
        if not self._authorized():
            self._json(401, {"error": "unauthorized"})
            return
        try:
            body = self._body()
            user_id = self._require_user(body)
            parsed = urlparse(self.path)
            if parsed.path == "/v1/notes":
                result = self.service.create_note(user_id, body.get("deck"), body.get("fields"), body.get("model", "Basic"), body.get("tags"))
            elif parsed.path == "/v1/import/preview":
                result = self.service.preview_import(user_id, body)
            elif parsed.path == "/v1/import/commit":
                result = self.service.commit_import(user_id, body.get("payload", {}), body.get("event_id"))
            elif parsed.path == "/v1/import/snapshot":
                result = self.service.import_snapshot(user_id, body.get("snapshot", {}), body.get("event_id"))
            elif parsed.path == "/v1/import/validate":
                result = self.service.validate_snapshot(user_id, body.get("snapshot", {}))
            elif parsed.path == "/v1/import/apkg":
                encoded = body.get("package_base64", "")
                if not isinstance(encoded, str) or len(encoded) > 12 * 1024 * 1024:
                    raise SchedulerError("package_base64 is too large")
                raw = base64.b64decode(encoded, validate=True)
                result = self.service.validate_snapshot(user_id, import_package(raw))
            elif parsed.path == "/v1/import/official-apkg":
                encoded = body.get("package_base64", "")
                if not isinstance(encoded, str) or len(encoded) > 12 * 1024 * 1024:
                    raise SchedulerError("package_base64 is too large")
                raw = base64.b64decode(encoded, validate=True)
                result = self.service.import_snapshot(user_id, import_official_package(raw, user_id), body.get("event_id"))
            elif parsed.path == "/v1/cards/query-due":
                result = self.service.due_cards(user_id, body.get("deck"), body.get("limit", 20), body.get("now"))
            elif parsed.path == "/v1/cards/query-all":
                result = self.service.all_cards(user_id, body.get("deck"), body.get("limit", 200))
            elif parsed.path == "/v1/pace/estimate":
                result = self.service.pace_estimate(user_id, body.get("deck"), body.get("new_limit", 20), body.get("now"))
            elif parsed.path == "/v1/mastery/cross-scenario":
                result = self.service.cross_scenario_mastery(user_id, body.get("deck"))
            elif parsed.path == "/v1/cards/preview":
                result = self.service.preview(user_id, body.get("card_id"), body.get("now"))
            elif parsed.path.startswith("/v1/cards/") and parsed.path.endswith("/answer"):
                card_id = self._card_id(parsed.path)
                result = self.service.answer(user_id, card_id, body.get("rating"), body.get("event_id"), body.get("expected_version"), body.get("now"), body.get("response_time_ms"))
            else:
                self._json(404, {"error": "not_found"})
                return
            self._json(200, result)
        except (SchedulerError, ValueError, TypeError) as exc:
            self._error(exc)
        except Exception:
            self._json(500, {"error": "internal_error"})

    def log_message(self, _format: str, *_args) -> None:
        return


def serve(host: str | None = None, port: int | None = None, db_path: str | None = None,
          shared_secret: str | None = None, shard_root: str | None = None,
          shard_count: int | None = None) -> ThreadingHTTPServer:
    host = host or os.environ.get("AI_EN_SCHEDULER_HOST", "127.0.0.1")
    if host not in {"127.0.0.1", "localhost"}:
        raise RuntimeError("scheduler host must be localhost")
    port = int(port or os.environ.get("AI_EN_SCHEDULER_PORT", "8092"))
    db_path = db_path or os.environ.get("AI_EN_SCHEDULER_DB", "data/scheduler.db")
    secret = shared_secret or os.environ.get("AI_EN_SCHEDULER_SECRET", "")
    if not secret:
        raise RuntimeError("AI_EN_SCHEDULER_SECRET is required")
    configured_root = shard_root or os.environ.get("AI_EN_SCHEDULER_SHARD_ROOT", "")
    database_url = os.environ.get("AI_EN_SCHEDULER_DATABASE_URL", "").strip()
    if configured_root and database_url:
        raise RuntimeError("configure either PostgreSQL or SQLite sharding, not both")
    if configured_root:
        count = shard_count if shard_count is not None else int(os.environ.get("AI_EN_SCHEDULER_SHARD_COUNT", "1"))
        service = SchedulerService.sharded(ShardRouter(configured_root, count))
    elif database_url:
        service = SchedulerService(database_url)
    else:
        service = SchedulerService(db_path)
    handler = type("BoundSchedulerHandler", (SchedulerHandler,), {"service": service, "shared_secret": secret})
    server = ThreadingHTTPServer((host, port), handler)
    server.scheduler_service = service
    return server


def main() -> None:
    server = serve()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.scheduler_service.close()
        server.server_close()


if __name__ == "__main__":
    main()
