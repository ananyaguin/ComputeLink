"""Prediction service checks. Run: python ai-service/test_ai.py"""

import os
import tempfile
import unittest
from pathlib import Path

os.environ["AI_MODEL_DIR"] = str(Path(tempfile.mkdtemp(prefix="computelink-ai-")))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

client = TestClient(app)


def worker(worker_id: str, **extra) -> dict:
    body = {
        "id": worker_id,
        "available": True,
        "benchmark_ms": 1000,
        "inflight": 0,
        "missed_heartbeats": 0,
        "heartbeat_reliability": 1,
        "recent_failures": 0,
        "disconnect_count": 0,
    }
    body.update(extra)
    return body


class PredictionTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = Path(os.environ["AI_MODEL_DIR"])
        for path in folder.glob("*"):
            path.unlink()

    def test_health_does_not_assign(self) -> None:
        body = client.get("/v1/health").json()
        self.assertTrue(body["ok"])
        self.assertFalse(body["assigns_tasks"])

    def test_unavailable_worker_scores_zero_and_is_avoided(self) -> None:
        response = client.post(
            "/v1/allocate/recommend",
            json={
                "benchmark_iters": 200_000,
                "workers": [worker("slow", available=False), worker("fast", benchmark_ms=100)],
                "tasks": [{"id": "t1", "kind": "hash_chain", "status": "PENDING", "complexity": 200_000}],
            },
        )
        body = response.json()
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(body["recommended_worker_id"], "fast")
        self.assertFalse(body["applied"])
        self.assertTrue(any("not available" in reason for reason in body["reasons"]))
        self.assertEqual(body["models"]["duration_trained"], False)

    def test_short_history_is_a_heuristic(self) -> None:
        response = client.post(
            "/v1/tasks/duration",
            json={
                "benchmark_iters": 100,
                "workers": [worker("a", benchmark_ms=50)],
                "tasks": [{"id": "t1", "kind": "hash_chain", "complexity": 100}],
            },
        )
        prediction = response.json()["predictions"][0]
        self.assertEqual(prediction["method"], "heuristic")
        self.assertEqual(prediction["predicted_ms"], 50)
        self.assertIsNone(prediction["model_version"])

    def test_train_refuses_a_small_sample(self) -> None:
        response = client.post("/v1/train", json={"rows": [{"elapsed_ms": 10, "complexity": 5}]})
        body = response.json()
        self.assertFalse(body["duration"]["trained"])
        self.assertFalse(client.get("/v1/models").json()["duration_trained"])

    def test_train_on_submitted_rows_reports_holdout_metrics(self) -> None:
        rows = []
        for index in range(40):
            complexity = 10 + index
            rows.append(
                {
                    "elapsed_ms": 2 * complexity,
                    "complexity": complexity,
                    "benchmark_ms": 100,
                    "inflight": 0,
                    "missed_heartbeats": 0,
                    "became_unavailable": index % 2 == 0,
                    "disconnect_count": index % 3,
                    "recent_failures": 0,
                    "heartbeat_reliability": 1,
                }
            )
        trained = client.post("/v1/train", json={"rows": rows})
        self.assertTrue(trained.json()["duration"]["trained"], trained.text)
        self.assertIn("holdout_mae_ms", trained.json()["duration"])
        self.assertTrue(trained.json()["failure"]["trained"], trained.text)
        duration = client.post(
            "/v1/tasks/duration",
            json={
                "workers": [worker("a")],
                "tasks": [{"id": "t1", "kind": "hash_chain", "complexity": 20}],
            },
        ).json()["predictions"][0]
        self.assertEqual(duration["method"], "trained")
        self.assertIsNotNone(duration["model_version"])
        report = client.get("/v1/report").json()["markdown"]
        self.assertIn("No scheduling experiment is stored", report)
        self.assertNotIn("faster than eager", report.lower())

    def test_finished_tasks_do_not_get_a_new_assignment(self) -> None:
        response = client.post(
            "/v1/allocate/recommend",
            json={
                "workers": [worker("a")],
                "tasks": [{"id": "done", "kind": "hash_chain", "status": "COMPLETED", "complexity": 100}],
            },
        )
        body = response.json()
        self.assertIsNone(body["recommended_worker_id"])
        self.assertFalse(body["applied"])
        self.assertTrue(any("No pending" in reason for reason in body["reasons"]))

    def test_score_uses_only_submitted_runs(self) -> None:
        response = client.post(
            "/v1/experiments/score",
            json={
                "runs": [
                    {
                        "strategy": "eager_claim",
                        "job_ms": 1000,
                        "task_durations": [100, 300],
                        "retries": 1,
                        "recovery_ms": 40,
                        "worker_task_counts": {"a": 1, "b": 3},
                    }
                ]
            },
        )
        body = response.json()
        self.assertEqual(body["strategies"]["eager_claim"]["mean_job_ms"], 1000)
        self.assertEqual(body["strategies"]["eager_claim"]["mean_task_ms"], 200)
        self.assertEqual(body["strategies"]["ai_assisted"]["runs"], 0)
        self.assertEqual(body["strategies"]["round_robin"]["runs"], 0)
        self.assertIn("None were invented", body["note"])


    def test_synthetic_training_is_labeled(self) -> None:
        from app.predict import synthetic_rows

        response = client.post("/v1/train", json={"rows": synthetic_rows(), "source": "synthetic"})
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["duration"]["trained"])
        self.assertGreaterEqual(body["duration"]["rows"], 24)
        self.assertIn("holdout_mae_ms", body["duration"])
        models = client.get("/v1/models").json()
        self.assertEqual(models["data_source"], "synthetic")
        self.assertIn("synthetic", models["note"])
        self.assertFalse(models["note"].lower().startswith("production"))
        self.assertIn(body["duration"]["model"], {"linear", "gradient_boosting"})
        self.assertIn("linear", body["duration"]["compared_mae_ms"])
        self.assertIn("gradient_boosting", body["duration"]["compared_mae_ms"])

    def test_token_is_required_only_when_set(self) -> None:
        os.environ["COMPUTELINK_AI_TOKEN"] = "test-token"
        try:
            denied = client.post("/v1/workers/suitability", json=worker("a"))
            self.assertEqual(denied.status_code, 401)
            allowed = client.post(
                "/v1/workers/suitability",
                json=worker("a"),
                headers={"X-Ai-Token": "test-token"},
            )
            self.assertEqual(allowed.status_code, 200)
            self.assertEqual(client.get("/v1/health").status_code, 200)
        finally:
            os.environ.pop("COMPUTELINK_AI_TOKEN", None)


if __name__ == "__main__":
    unittest.main()
