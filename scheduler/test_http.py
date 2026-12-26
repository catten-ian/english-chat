import json
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from .app import serve


class SchedulerHttpTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.server = serve(port=0, db_path=str(Path(self.tmp.name) / "scheduler.db"), shared_secret="test-secret")
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.server.scheduler_service.close()
        self.thread.join(timeout=2)
        self.tmp.cleanup()

    def request(self, path, body=None, secret="test-secret", user="alice"):
        payload = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
        headers = {"X-Scheduler-Secret": secret, "X-Scheduler-User": user}
        if payload is not None:
            headers["Content-Type"] = "application/json"
        method = "POST" if payload is not None else "GET"
        request = Request(self.base + path, data=payload, headers=headers, method=method)
        return json.loads(urlopen(request).read().decode("utf-8"))

    def test_health_is_public_but_data_requires_secret_and_user(self):
        health = self.request("/health")
        self.assertTrue(health["ok"])
        self.assertEqual(health["data_version"], "scheduler-json-v1")
        self.assertEqual(health["storage_mode"], "sqlite-single-writer")
        self.assertEqual(health["scaling_status"], "migration-ready-not-horizontal")
        with self.assertRaises(HTTPError) as missing_secret:
            self.request("/v1/decks", secret="")
        self.assertEqual(missing_secret.exception.code, 401)
        with self.assertRaises(HTTPError) as missing_user:
            self.request("/v1/decks", user="")
        self.assertEqual(missing_user.exception.code, 400)

    def test_http_create_query_preview_answer_and_replay(self):
        created = self.request("/v1/notes", {"deck": "English", "fields": {"Front": "hello", "Back": "你好"}})
        card_id = created["data"]["id"]
        self.assertEqual(self.request("/v1/cards/query-due", {})["data"][0]["id"], card_id)
        preview = self.request("/v1/cards/preview", {"card_id": card_id})
        self.assertEqual(set(preview["data"]["options"]), {"again", "hard", "good", "easy"})
        answer = self.request(f"/v1/cards/{card_id}/answer", {"rating": "good", "event_id": "e1"})
        replay = self.request(f"/v1/cards/{card_id}/answer", {"rating": "again", "event_id": "e1"})
        self.assertEqual(answer, replay)
        all_cards = self.request("/v1/cards/query-all", {"limit": 20})
        self.assertEqual([item["id"] for item in all_cards["data"]], [card_id])
        self.assertEqual(all_cards["data"][0]["scheduled_days"], answer["data"]["card"]["scheduled_days"])

    def test_http_pace_and_cross_scenario_mastery_are_user_scoped(self):
        card_a = self.request("/v1/notes", {"deck": "Scenario A", "fields": {"Front": "a", "Back": "A"},
                                             "tags": ["concept:tense", "scenario:dialogue"]})["data"]["id"]
        card_b = self.request("/v1/notes", {"deck": "Scenario B", "fields": {"Front": "b", "Back": "B"},
                                             "tags": ["concept:tense", "scenario:story"]})["data"]["id"]
        self.request(f"/v1/cards/{card_a}/answer", {"rating": "good", "event_id": "http-a", "response_time_ms": 1500})
        self.request(f"/v1/cards/{card_b}/answer", {"rating": "easy", "event_id": "http-b", "response_time_ms": 2500})
        pace = self.request("/v1/pace/estimate", {"new_limit": 2})["data"]
        self.assertEqual(pace["response_time_sample_count"], 2)
        self.assertIn("estimated_total_seconds", pace)
        mastery = self.request("/v1/mastery/cross-scenario", {})["data"]
        self.assertEqual(mastery[0]["mastery_status"], "cross-scenario-evidence")
        self.assertEqual(self.request("/v1/mastery/cross-scenario", {}, user="bob")["data"], [])

    def test_query_all_is_user_scoped(self):
        created = self.request("/v1/notes", {"deck": "Private", "fields": {"Front": "a", "Back": "b"}}, user="alice")
        self.assertEqual(self.request("/v1/cards/query-all", {}, user="alice")["data"][0]["id"], created["data"]["id"])
        self.assertEqual(self.request("/v1/cards/query-all", {}, user="bob")["data"], [])

    def test_import_preview_commit_and_export(self):
        payload = {"notes": [{"deck": "Imported", "note_id": "n-http", "card_id": "c-http",
                               "fields": {"Front": "one", "Back": "一"}}]}
        self.assertTrue(self.request("/v1/import/preview", payload)["data"]["requires_commit"])
        committed = self.request("/v1/import/commit", {"payload": payload, "event_id": "import-http"})
        self.assertEqual(committed["data"]["count"], 1)
        exported = self.request("/v1/export")
        self.assertEqual(exported["data"]["format"], "scheduler-json-v1")
        self.assertEqual(exported["data"]["notes"][0]["fields"]["Back"], "一")

    def test_apkg_export_and_validate_import(self):
        self.request("/v1/notes", {"deck": "English", "fields": {"Front": "one", "Back": "一"}})
        package = self.request("/v1/export/apkg")
        self.assertEqual(package["format"], "native-anki-apkg-v1")
        validated = self.request("/v1/import/apkg", {"package_base64": package["package_base64"]})
        self.assertTrue(validated["data"]["valid"])

    def test_apkg_export_packaging_error_returns_json_error(self):
        import unittest.mock
        with unittest.mock.patch("scheduler.app.export_package", side_effect=ValueError("package failure")):
            request = Request(self.base + "/v1/export/apkg", headers={
                "X-Scheduler-Secret": "test-secret", "X-Scheduler-User": "alice"})
            with self.assertRaises(HTTPError) as failure:
                urlopen(request)
            self.assertEqual(failure.exception.code, 400)
            body = json.loads(failure.exception.read().decode("utf-8"))
            self.assertEqual(body["error"], "invalid_request")

    def test_official_apkg_export_and_import(self):
        self.request("/v1/notes", {"deck": "English", "fields": {"Front": "one", "Back": "一"}})
        package = self.request("/v1/export/official-apkg")
        self.assertEqual(package["format"], "anki-apkg-v1")
        imported = self.request("/v1/import/official-apkg", {
            "package_base64": package["package_base64"], "event_id": "official-http-import"
        }, user="bob")
        self.assertEqual(imported["data"]["count"], 1)
        self.assertEqual(len(self.request("/v1/cards/query-all", {}, user="bob")["data"]), 1)

    def test_malformed_body_and_path_are_rejected(self):
        request = Request(self.base + "/v1/cards/%2F/answer", data=b'{}',
                          headers={"X-Scheduler-Secret": "test-secret", "X-Scheduler-User": "alice",
                                   "Content-Type": "application/json"}, method="POST")
        with self.assertRaises(HTTPError) as bad_path:
            urlopen(request)
        self.assertEqual(bad_path.exception.code, 400)

        request = Request(self.base + "/v1/notes", data=b"not-json",
                          headers={"X-Scheduler-Secret": "test-secret", "X-Scheduler-User": "alice",
                                   "Content-Type": "application/json"}, method="POST")
        with self.assertRaises(HTTPError) as bad_json:
            urlopen(request)
        self.assertEqual(bad_json.exception.code, 400)

        request = Request(self.base + "/v1/import/apkg", data=b'{"package_base64":"%%%"}',
                          headers={"X-Scheduler-Secret": "test-secret", "X-Scheduler-User": "alice",
                                   "Content-Type": "application/json"}, method="POST")
        with self.assertRaises(HTTPError) as bad_package:
            urlopen(request)
        self.assertEqual(bad_package.exception.code, 400)

    def test_snapshot_restore_endpoint_validates_and_restores_content(self):
        self.request("/v1/notes", {"deck": "Restore", "fields": {"Front": "x", "Back": "y"}})
        snapshot = self.request("/v1/export")["data"]
        self.assertTrue(self.request("/v1/import/validate", {"snapshot": snapshot})["data"]["valid"])
        with self.assertRaises(HTTPError) as conflict:
            self.request("/v1/import/snapshot", {"snapshot": snapshot, "event_id": "restore-http"})
        self.assertEqual(conflict.exception.code, 409)

    def test_options_reports_internal_methods_without_auth(self):
        request = Request(self.base + "/v1/notes", method="OPTIONS")
        response = urlopen(request)
        self.assertEqual(response.status, 204)
        self.assertIn("POST", response.headers.get("Allow", ""))

    def test_scheduler_refuses_non_localhost_binding(self):
        from .app import serve
        with self.assertRaises(RuntimeError):
            serve(host="0.0.0.0", port=0, db_path=str(Path(self.tmp.name) / "unsafe.db"),
                 shared_secret="test-secret")


if __name__ == "__main__":
    unittest.main()
