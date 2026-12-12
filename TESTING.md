# Testing

Backend, from `backend-java`, with `backend-java/.env` loaded and Java 21:

```bash
./mvnw test
```

Frontend, from `frontend`:

```bash
npx tsc --noEmit
npx vitest run
```

Prediction service, from `ai-service`:

```bash
.venv/bin/python test_ai.py
```

`SumSquaresFlowTest` creates a session, joins a worker, rejects a bad checkpoint, accepts a prefix that matches the sum, accepts the closed-form result, and accepts the same result again. `TileMathTest` checks the closed form. `test_ai.py` trains on synthetic rows and checks that the model status says they are synthetic.

A browser pass for accounts and invitations was done earlier. A new two-device run and an offline disconnect drill were not repeated after these changes.
