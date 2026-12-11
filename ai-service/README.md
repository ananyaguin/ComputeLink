# ComputeLink prediction service

This process answers prediction requests. It does not create sessions, register workers, store tasks, or assign work.

The coordinator in this repository is still the Python FastAPI app on port 8000. It keeps using eager claim. There is no Java or MySQL module in the tree, so nothing here writes predictions into MySQL. A Java coordinator should call the endpoints below and keep the decision.

Run it on port 8001, beside the coordinator:

```bash
cd /Users/AnanyasMac/Desktop/ComputeLink
python3 -m venv ai-service/.venv
ai-service/.venv/bin/python -m pip install -r ai-service/requirements.txt
ai-service/.venv/bin/python -m uvicorn app.main:app --app-dir ai-service --host 0.0.0.0 --port 8001
```

Train from a file of measured rows:

```bash
ai-service/.venv/bin/python ai-service/train.py rows.json
```

Tests:

```bash
ai-service/.venv/bin/python ai-service/test_ai.py
```

## What each answer means

Until `POST /v1/train` succeeds, every number is a heuristic and `method` is `heuristic` or `insufficient_data`.

- Suitability is `heartbeat reliability × speed × load × failure factor`. Speed is `1 / (1 + benchmark_ms / 1000)`. A missing benchmark uses 0.5. An unavailable worker scores 0.
- Duration uses the mean of that worker's finished tasks of the same kind, scaled by complexity, once three samples exist. A hash-chain task with no history uses `benchmark_ms × complexity / benchmark_iters`. Other kinds without history return no number.
- Failure risk is the chance the worker becomes unavailable to ComputeLink. It is not a hardware-failure prediction. The heuristic is `0.35×missed beats + 0.25×disconnects + 0.25×task failures + 0.15×offline`, with each count capped at 5.
- Allocation ranks available workers by `predicted duration × (1 + failure risk) × (1 + in-flight tasks)`. The response sets `applied` to false.

`POST /v1/train` fits a linear regression for duration and a logistic regression for unavailability only when at least 24 rows are present. The failure model also needs both outcomes. The response includes holdout MAE, R², or accuracy from a 25% split of those rows. Those metrics describe the submitted rows. They are not a claim that AI scheduling is faster.

`POST /v1/experiments/score` averages `job_ms`, task durations, retries, recovery time, and the spread of `worker_task_counts` for `round_robin`, `eager_claim`, and `ai_assisted`. A strategy with no submitted runs is reported as zero runs. The service does not fill in the missing strategy.

## Endpoints

| Method | Path | Body |
| --- | --- | --- |
| GET | `/v1/health` | |
| GET | `/v1/models` | |
| GET | `/v1/report` | |
| POST | `/v1/workers/suitability` | one worker |
| POST | `/v1/workers/failure-risk` | one worker |
| POST | `/v1/tasks/duration` | `workers`, `tasks`, `history`, `benchmark_iters` |
| POST | `/v1/allocate/recommend` | same as duration |
| POST | `/v1/train` | `{rows: [...]}` |
| POST | `/v1/experiments/score` | `{runs: [...]}` |

Worker fields: `id`, `available`, `benchmark_ms`, `inflight`, `missed_heartbeats`, `heartbeat_reliability`, `recent_failures`, `disconnect_count`.

Task fields: `id`, `kind`, `status`, `complexity`. History rows: `worker_id`, `kind`, `complexity`, `elapsed_ms`.

Train row fields: `elapsed_ms`, `complexity`, `benchmark_ms`, `inflight`, `missed_heartbeats`, `heartbeat_reliability`, `recent_failures`, `disconnect_count`, `became_unavailable`.

## What Java should do when it owns allocation

Call `POST /v1/allocate/recommend` with the workers and the oldest pending task. If the call fails or times out, assign with eager claim and record that the prediction was skipped. If it succeeds, Java still chooses the worker, stores the predicted milliseconds and the model version, and later stores the measured duration. Compare those two stored numbers. Do not treat this service as the source of task state.
