# Model evaluation

No duration model and no unavailability model have been trained on ComputeLink task history.

No round-robin run, eager-claim run, or AI-assisted run has been submitted for comparison. This file does not contain a winner, a speedup, or a utilization figure.

`GET /v1/report` repeats the live model status. `POST /v1/experiments/score` will average runs only after a coordinator records them and posts the measured times. `POST /v1/train` will add holdout MAE, R², and accuracy after at least 24 real rows are submitted. Those holdout numbers describe that training set. They are not a scheduling result.

The automated test `test_train_on_submitted_rows_reports_holdout_metrics` fits both models on a synthetic line (`elapsed_ms = 2 × complexity`) to prove the training path returns holdout metrics. That fixture is not ComputeLink traffic and is not copied here.
