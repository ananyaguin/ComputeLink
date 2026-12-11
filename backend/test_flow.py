"""Coordinator flow checks. Run: python backend/test_flow.py"""

import base64
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))
os.environ["SWARM_DB"] = str(Path(tempfile.gettempdir()) / "swarm-ai-test.db")
os.environ["SWARM_LAN_IP"] = "192.168.9.9"
os.environ["SWARM_DISABLE_SWEEP"] = "1"
os.environ["SWARM_FRONTEND_PORT"] = "5173"

from fastapi.testclient import TestClient  # noqa: E402
from starlette.websockets import WebSocketDisconnect  # noqa: E402

from app.clock import advance, reset  # noqa: E402
from app.compute import fold_bytes, hash_chain, render_tile  # noqa: E402
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Settings  # noqa: E402


def reset_db() -> None:
    Base.metadata.drop_all(bind=engine())
    Base.metadata.create_all(bind=engine())
    db = SessionLocal()
    try:
        db.add(Settings(id=1))
        db.commit()
    finally:
        db.close()


def token_from(url: str) -> str:
    return parse_qs(urlparse(url).query)["token"][0]


class SwarmFlowTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.client = TestClient(app)
        cls.client.__enter__()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.client.__exit__(None, None, None)

    def setUp(self) -> None:
        reset()
        reset_db()

    def test_hash_matches_browser_implementation(self) -> None:
        cases = [
            [0, 0, 1],
            [0, 1, 1],
            [0, 1000, 42],
            [10, 10, 99],
            [100, 5000, 7],
            [0, 3, 4294967295],
            [50, 80, 123456],
        ]
        runner = (
            "import { hashChain } from './hashchain.ts';"
            "const cases = JSON.parse(process.argv[1]);"
            "const out = cases.map((item) => hashChain(item[0], item[1], item[2]));"
            "console.log(JSON.stringify(out));"
        )
        completed = subprocess.run(
            ["node", "--experimental-strip-types", "--input-type=module", "-e", runner, json.dumps(cases)],
            cwd=ROOT / "frontend" / "src",
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)
        got = json.loads(completed.stdout)
        expected = [hash_chain(start, end, seed) for start, end, seed in cases]
        self.assertEqual(got, expected)

    def test_payload_limit(self) -> None:
        response = self.client.post(
            "/api/sessions",
            content=b"x" * 70_000,
            headers={"content-type": "application/json"},
        )
        self.assertEqual(response.status_code, 413)

    def test_join_link_is_scoped_and_expires(self) -> None:
        created = self.client.post("/api/sessions", json={"name": "Lab"}).json()
        other = self.client.post("/api/sessions", json={"name": "Other"}).json()
        sid = created["session"]["id"]
        token = token_from(created["join_url"])
        other_token = token_from(other["join_url"])
        self.assertNotIn("localhost", created["join_url"])
        self.assertIn("192.168.9.9:5173", created["join_url"])
        scoped = self.client.get(
            f"/api/sessions/{sid}/join-info",
            headers={"X-Join-Token": other_token},
        )
        self.assertEqual(scoped.status_code, 401)
        advance(13 * 3600)
        expired = self.client.get(
            f"/api/sessions/{sid}/join-info",
            headers={"X-Join-Token": token},
        )
        self.assertEqual(expired.status_code, 401)
        rotated = self.client.post(
            f"/api/sessions/{sid}/join-token",
            headers={"X-Master-Token": created["master_token"]},
        )
        self.assertEqual(rotated.status_code, 200)
        fresh = token_from(rotated.json()["join_url"])
        ok = self.client.get(
            f"/api/sessions/{sid}/join-info",
            headers={"X-Join-Token": fresh},
        )
        self.assertEqual(ok.status_code, 200)
        self.assertNotIn(fresh, json.dumps(self._events(sid, created["master_token"])))

    def test_workers_tasks_and_leases(self) -> None:
        created = self.client.post("/api/sessions", json={"name": "Lab"}).json()
        sid = created["session"]["id"]
        master = created["master_token"]
        token = token_from(created["join_url"])
        mh = {"X-Master-Token": master}
        self.assertEqual(self.client.get(f"/api/sessions/{sid}").status_code, 401)

        denied = self.client.post(
            f"/api/sessions/{sid}/join",
            json={"token": "definitely-not-the-join-token", "display_name": "Nope"},
        )
        self.assertEqual(denied.status_code, 401)

        first = self._join(sid, token, "Ada")
        wid = first["worker_id"]
        wh = {"X-Worker-Id": wid, "X-Worker-Token": first["worker_token"]}
        beat = self.client.post(f"/api/workers/{wid}/heartbeat", headers={"X-Worker-Token": first["worker_token"]})
        self.assertEqual(beat.status_code, 200)
        self.assertEqual(beat.json()["status"], "online")

        advance(5)
        early = self.client.post(f"/api/sessions/{sid}/recover", headers=mh)
        self.assertEqual(early.json()["workers_marked_offline"], 0)
        self.assertEqual(self._workers(sid, master)[0]["status"], "online")
        self.assertGreaterEqual(self._workers(sid, master)[0]["missed_heartbeats"], 1)

        advance(12)
        late = self.client.post(f"/api/sessions/{sid}/recover", headers=mh)
        self.assertEqual(late.json()["workers_marked_offline"], 1)
        self.assertEqual(self._workers(sid, master)[0]["status"], "offline")
        again = self.client.post(f"/api/workers/{wid}/heartbeat", headers={"X-Worker-Token": first["worker_token"]})
        self.assertEqual(again.json()["status"], "online")

        paused = self.client.post(f"/api/workers/{wid}/pause", headers={"X-Worker-Token": first["worker_token"]})
        self.assertEqual(paused.json()["status"], "paused")
        self.client.post(f"/api/sessions/{sid}/start", headers=mh)
        blocked = self.client.post(f"/api/sessions/{sid}/tasks/claim", headers=wh)
        self.assertEqual(blocked.status_code, 409)
        self.client.post(f"/api/workers/{wid}/resume", headers={"X-Worker-Token": first["worker_token"]})

        job = self.client.post(
            f"/api/sessions/{sid}/jobs",
            headers=mh,
            json={"name": "Scan", "total_units": 2000, "chunk_size": 1000},
        )
        self.assertEqual(job.status_code, 200)
        self.assertEqual(job.json()["task_count"], 2)
        self.assertEqual(job.json()["kind"], "hash_chain")

        second = self._join(sid, token, "Bea")
        wh2 = {"X-Worker-Id": second["worker_id"], "X-Worker-Token": second["worker_token"]}
        claim_a = self.client.post(f"/api/sessions/{sid}/tasks/claim", headers=wh).json()["task"]
        claim_b = self.client.post(f"/api/sessions/{sid}/tasks/claim", headers=wh2).json()["task"]
        self.assertIsNotNone(claim_a)
        self.assertNotEqual(claim_a["task_id"], claim_b["task_id"])
        self.assertNotIn("lease_token", json.dumps(self._tasks(sid, master)))

        running = self.client.post(
            f"/api/tasks/{claim_a['task_id']}/progress",
            headers=wh,
            json={"attempt_id": claim_a["attempt_id"], "lease_token": claim_a["lease_token"], "fraction": 0.1},
        )
        self.assertEqual(running.json()["status"], "RUNNING")
        expected = hash_chain(claim_a["start"], claim_a["end"], claim_a["seed"])
        wrong = self.client.post(
            f"/api/tasks/{claim_a['task_id']}/result",
            headers=wh,
            json={
                "attempt_id": claim_a["attempt_id"],
                "lease_token": claim_a["lease_token"],
                "value": (expected + 1) % 4294967296,
                "elapsed_ms": 12,
            },
        )
        self.assertEqual(wrong.status_code, 200)
        self.assertFalse(wrong.json()["valid"])
        failed = self.client.get(f"/api/tasks/{claim_a['task_id']}", headers=mh).json()
        self.assertEqual(failed["status"], "FAILED")
        stale = self.client.post(
            f"/api/tasks/{claim_a['task_id']}/result",
            headers=wh,
            json={
                "attempt_id": claim_a["attempt_id"],
                "lease_token": claim_a["lease_token"],
                "value": 1,
                "elapsed_ms": 1,
            },
        )
        self.assertEqual(stale.status_code, 409)
        stolen = self.client.post(
            f"/api/tasks/{claim_b['task_id']}/result",
            headers=wh,
            json={
                "attempt_id": claim_b["attempt_id"],
                "lease_token": claim_b["lease_token"],
                "value": 1,
                "elapsed_ms": 1,
            },
        )
        self.assertEqual(stolen.status_code, 409)

        self.client.post(f"/api/tasks/{claim_a['task_id']}/requeue", headers=mh)
        reclaimed = self.client.post(f"/api/sessions/{sid}/tasks/claim", headers=wh).json()["task"]
        self.assertEqual(reclaimed["task_id"], claim_a["task_id"])
        self.assertNotEqual(reclaimed["lease_token"], claim_a["lease_token"])
        self._finish(wh, reclaimed)
        self._finish(wh2, claim_b)
        finished = self.client.get(f"/api/jobs/{job.json()['id']}", headers=mh).json()
        self.assertEqual(finished["status"], "completed")
        self.assertEqual(len(finished["assembled"]["chunks"]), 2)
        for chunk in finished["assembled"]["chunks"]:
            self.assertEqual(chunk["value"], hash_chain(chunk["start"], chunk["end"], finished["seed"]))

        prefs = self.client.get("/api/settings").json()
        prefs["lease_s"] = 1
        updated = self.client.put(f"/api/sessions/{sid}/settings", headers=mh, json=prefs)
        self.assertEqual(updated.status_code, 200)
        tiny = self.client.post(
            f"/api/sessions/{sid}/jobs",
            headers=mh,
            json={"name": "Lease", "total_units": 10, "chunk_size": 10},
        )
        leased = self.client.post(f"/api/sessions/{sid}/tasks/claim", headers=wh).json()["task"]
        advance(2)
        recovered = self.client.post(f"/api/sessions/{sid}/recover", headers=mh).json()
        self.assertGreaterEqual(recovered["tasks_requeued"], 1)
        expired = self.client.post(
            f"/api/tasks/{leased['task_id']}/result",
            headers=wh,
            json={
                "attempt_id": leased["attempt_id"],
                "lease_token": leased["lease_token"],
                "value": hash_chain(leased["start"], leased["end"], leased["seed"]),
                "elapsed_ms": 1,
            },
        )
        self.assertEqual(expired.status_code, 409)
        attempts = self.client.get(f"/api/tasks/{leased['task_id']}", headers=mh).json()["attempts"]
        self.assertTrue(any(item["status"] == "expired" for item in attempts))

        left = self.client.post(f"/api/workers/{wid}/leave", headers={"X-Worker-Token": first["worker_token"]})
        self.assertEqual(left.json()["status"], "left")
        self.assertEqual(
            self.client.post(f"/api/workers/{wid}/heartbeat", headers={"X-Worker-Token": first["worker_token"]}).status_code,
            409,
        )
        self.assertEqual(self.client.post(f"/api/sessions/{sid}/tasks/claim", headers=wh).status_code, 409)
        self.client.post(f"/api/sessions/{sid}/stop", headers=mh)
        stopped = self._join_raw(sid, token, "Cara")
        self.assertEqual(stopped.status_code, 409)

        blob = json.dumps(self._events(sid, master)) + json.dumps(self._workers(sid, master))
        self.assertNotIn(master, blob)
        self.assertNotIn(token, blob)
        self.assertNotIn(first["worker_token"], blob)

        bad_settings = dict(prefs)
        bad_settings["heartbeat_interval_s"] = 10
        bad_settings["heartbeat_timeout_s"] = 12
        self.assertEqual(
            self.client.put(f"/api/sessions/{sid}/settings", headers=mh, json=bad_settings).status_code,
            422,
        )

    def test_socket_auth_and_push(self) -> None:
        created = self.client.post("/api/sessions", json={"name": "Live"}).json()
        sid = created["session"]["id"]
        master = created["master_token"]
        with self.client.websocket_connect(f"/ws/{sid}") as socket:
            socket.send_json({"role": "master", "master_token": "not-the-master-token"})
            with self.assertRaises(WebSocketDisconnect) as caught:
                socket.receive_json()
        self.assertEqual(caught.exception.code, 4401)

        with self.client.websocket_connect(f"/ws/{sid}") as socket:
            socket.send_json({"role": "master", "master_token": master})
            self.assertEqual(socket.receive_json()["type"], "ready")
            self._join(sid, token_from(created["join_url"]), "Ada")
            message = socket.receive_json()
            self.assertEqual(message["type"], "changed")

    def _join(self, session_id: str, token: str, name: str) -> dict:
        response = self._join_raw(session_id, token, name)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def _join_raw(self, session_id: str, token: str, name: str):
        return self.client.post(
            f"/api/sessions/{session_id}/join",
            json={
                "token": token,
                "display_name": name,
                "hardware_concurrency": 8,
                "device_memory_gb": 8,
                "browser": "Chrome",
                "device_type": "desktop",
                "user_agent": "test",
            },
        )

    def _finish(self, headers: dict, task: dict) -> None:
        value = hash_chain(task["start"], task["end"], task["seed"])
        response = self.client.post(
            f"/api/tasks/{task['task_id']}/result",
            headers=headers,
            json={
                "attempt_id": task["attempt_id"],
                "lease_token": task["lease_token"],
                "value": value,
                "elapsed_ms": 20,
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertTrue(response.json()["valid"])

    def test_mandelbrot_tile_matches_javascript_and_is_verified(self) -> None:
        runner = (
            "import { tileChecksum } from './mandelbrot.ts';"
            "const spec = JSON.parse(process.argv[1]);"
            "console.log(String(tileChecksum(spec.index, spec.cols, spec.rows, spec.width, spec.height, spec.maxIter, spec.zoom ?? 1)));"
        )
        spec = {"index": 0, "cols": 2, "rows": 2, "width": 48, "height": 48, "maxIter": 20}
        completed = subprocess.run(
            ["node", "--experimental-strip-types", "--input-type=module", "-e", runner, json.dumps(spec)],
            cwd=ROOT / "frontend" / "src",
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)
        expected = fold_bytes(render_tile(0, 2, 2, 48, 48, 20))
        self.assertEqual(int(completed.stdout.strip()), expected)
        zoomed = subprocess.run(
            ["node", "--experimental-strip-types", "--input-type=module", "-e", runner, json.dumps({**spec, "zoom": 3})],
            cwd=ROOT / "frontend" / "src",
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(zoomed.returncode, 0, zoomed.stderr)
        self.assertEqual(int(zoomed.stdout.strip()), fold_bytes(render_tile(0, 2, 2, 48, 48, 20, 3)))

        created = self.client.post("/api/sessions", json={"name": "Image", "description": "Demo"}).json()
        sid = created["session"]["id"]
        master = created["master_token"]
        self.assertEqual(created["session"]["description"], "Demo")
        mh = {"X-Master-Token": master}
        self.client.post(f"/api/sessions/{sid}/start", headers=mh)
        joined = self._join(sid, token_from(created["join_url"]), "Ada")
        wh = {"X-Worker-Id": joined["worker_id"], "X-Worker-Token": joined["worker_token"]}
        job = self.client.post(
            f"/api/sessions/{sid}/jobs",
            headers=mh,
            json={
                "name": "Set",
                "kind": "mandelbrot",
                "width": 48,
                "height": 48,
                "max_iter": 20,
                "tiles": 4,
                "quality": "draft",
            },
        )
        self.assertEqual(job.status_code, 200, job.text)
        self.assertEqual(job.json()["task_count"], 4)
        self.assertEqual(job.json()["params"]["cols"], 2)
        claim = self.client.post(f"/api/sessions/{sid}/tasks/claim", headers=wh).json()["task"]
        self.assertEqual(claim["kind"], "mandelbrot")
        raw = render_tile(
            claim["tile"], claim["cols"], claim["rows"], claim["width"], claim["height"], claim["max_iter"], claim["zoom"]
        )
        value = fold_bytes(raw)
        done = self.client.post(
            f"/api/tasks/{claim['task_id']}/result",
            headers=wh,
            json={
                "attempt_id": claim["attempt_id"],
                "lease_token": claim["lease_token"],
                "value": value,
                "elapsed_ms": 5,
                "pixels": base64.b64encode(raw).decode(),
            },
        )
        self.assertTrue(done.json()["valid"], done.text)
        stored = self.client.get(f"/api/jobs/{job.json()['id']}/tiles", headers=mh).json()
        self.assertEqual(stored[0]["pixels"], base64.b64encode(raw).decode())
        bad = (value + 3) % 4294967296
        other = self.client.post(f"/api/sessions/{sid}/tasks/claim", headers=wh).json()["task"]
        rejected = self.client.post(
            f"/api/tasks/{other['task_id']}/result",
            headers=wh,
            json={
                "attempt_id": other["attempt_id"],
                "lease_token": other["lease_token"],
                "value": bad,
                "elapsed_ms": 4,
            },
        )
        self.assertFalse(rejected.json()["valid"])

    def test_disconnect_requeues_unfinished_and_rejects_a_stale_result(self) -> None:
        created = self.client.post("/api/sessions", json={"name": "Drop"}).json()
        sid = created["session"]["id"]
        master = created["master_token"]
        mh = {"X-Master-Token": master}
        self.client.post(f"/api/sessions/{sid}/start", headers=mh)
        first = self._join(sid, token_from(created["join_url"]), "Ada")
        second = self._join(sid, token_from(created["join_url"]), "Bea")
        wh = {"X-Worker-Id": first["worker_id"], "X-Worker-Token": first["worker_token"]}
        wh2 = {"X-Worker-Id": second["worker_id"], "X-Worker-Token": second["worker_token"]}
        job = self.client.post(
            f"/api/sessions/{sid}/jobs",
            headers=mh,
            json={"name": "Set", "kind": "mandelbrot", "width": 48, "height": 48, "max_iter": 20, "tiles": 4, "zoom": 1},
        )
        self.assertEqual(job.status_code, 200, job.text)
        claim = self.client.post(f"/api/sessions/{sid}/tasks/claim", headers=wh).json()["task"]
        blocked = self.client.post(f"/api/sessions/{sid}/tasks/claim", headers=wh).json()["task"]
        self.assertIsNone(blocked)
        raw = render_tile(claim["tile"], claim["cols"], claim["rows"], claim["width"], claim["height"], claim["max_iter"], 1)
        finished = self.client.post(
            f"/api/tasks/{claim['task_id']}/result",
            headers=wh,
            json={
                "attempt_id": claim["attempt_id"],
                "lease_token": claim["lease_token"],
                "value": fold_bytes(raw),
                "elapsed_ms": 3,
                "pixels": base64.b64encode(raw).decode(),
            },
        )
        self.assertTrue(finished.json()["valid"])
        held = self.client.post(f"/api/sessions/{sid}/tasks/claim", headers=wh).json()["task"]
        self.assertIsNotNone(held)
        dropped = self.client.post(
            f"/api/sessions/{sid}/test-disconnect",
            headers=mh,
            json={"worker_id": first["worker_id"]},
        )
        self.assertEqual(dropped.status_code, 200, dropped.text)
        late = self.client.post(
            f"/api/tasks/{held['task_id']}/result",
            headers=wh,
            json={
                "attempt_id": held["attempt_id"],
                "lease_token": held["lease_token"],
                "value": 1,
                "elapsed_ms": 1,
                "pixels": base64.b64encode(bytes(16)).decode(),
            },
        )
        self.assertEqual(late.status_code, 409)
        statuses = {task["id"]: task["status"] for task in self._tasks(sid, master)}
        self.assertEqual(statuses[claim["task_id"]], "COMPLETED")
        self.assertEqual(statuses[held["task_id"]], "REQUEUED")
        taken = self.client.post(f"/api/sessions/{sid}/tasks/claim", headers=wh2).json()["task"]
        self.assertEqual(taken["task_id"], held["task_id"])
        self.assertNotEqual(taken["lease_token"], held["lease_token"])
        kinds = [event["kind"] for event in self._events(sid, master)]
        self.assertIn("worker.disconnected", kinds)
        self.assertIn("task.reassigned", kinds)

    def test_retry_limit_fails_the_task(self) -> None:
        created = self.client.post("/api/sessions", json={"name": "Retries"}).json()
        sid = created["session"]["id"]
        master = created["master_token"]
        mh = {"X-Master-Token": master}
        self.client.post(f"/api/sessions/{sid}/start", headers=mh)
        prefs = self.client.get("/api/settings").json()
        prefs["lease_s"] = 1
        self.assertEqual(self.client.put(f"/api/sessions/{sid}/settings", headers=mh, json=prefs).status_code, 200)
        joined = self._join(sid, token_from(created["join_url"]), "Ada")
        wh = {"X-Worker-Id": joined["worker_id"], "X-Worker-Token": joined["worker_token"]}
        self.client.post(
            f"/api/sessions/{sid}/jobs",
            headers=mh,
            json={"name": "Once", "total_units": 10, "chunk_size": 10},
        )
        task_id = ""
        for _ in range(5):
            claim = self.client.post(f"/api/sessions/{sid}/tasks/claim", headers=wh).json()["task"]
            self.assertIsNotNone(claim)
            task_id = claim["task_id"]
            advance(2)
            self.client.post(f"/api/sessions/{sid}/recover", headers=mh)
        row = next(task for task in self._tasks(sid, master) if task["id"] == task_id)
        self.assertEqual(row["status"], "FAILED")
        self.assertGreaterEqual(row["attempt_number"], 5)

    def _workers(self, session_id: str, master: str) -> list:
        response = self.client.get(
            f"/api/sessions/{session_id}/workers",
            headers={"X-Master-Token": master},
        )
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def _tasks(self, session_id: str, master: str) -> list:
        response = self.client.get(
            f"/api/sessions/{session_id}/tasks",
            headers={"X-Master-Token": master},
        )
        return response.json()

    def _events(self, session_id: str, master: str) -> list:
        response = self.client.get(
            f"/api/sessions/{session_id}/events",
            headers={"X-Master-Token": master},
        )
        return response.json()


if __name__ == "__main__":
    unittest.main()
