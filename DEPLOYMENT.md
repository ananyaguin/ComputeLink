# Deployment

Local development:

```bash
# Java, from backend-java, with backend-java/.env loaded and Java 21
./mvnw spring-boot:run

# Frontend
cd frontend && npm run dev

# Prediction service
cd ai-service && .venv/bin/python -m uvicorn app.main:app --port 8001
```

Health: `GET http://127.0.0.1:8080/api/health` and `GET http://127.0.0.1:8001/v1/health`.

`docker-compose.yml` builds the Java app, the prediction service, and the frontend, and starts MySQL on host port 3307 so it does not take the local MySQL port. The prediction service has no published port. Set `DB_PASSWORD`, `MYSQL_ROOT_PASSWORD`, and `COMPUTELINK_AI_TOKEN` in the environment. Do not commit those values. Compose was not started in this session, and there is no TLS certificate in the file. Put HTTPS on a proxy in front of the published ports.

The Java image reads `DB_HOST`. Confirm `backend-java` maps that variable before relying on Compose. If it still reads a URL from `.env` only, keep using the local process.

HTTPS, a public WebSocket proxy, and a shared rate-limit store are not configured. Do not call this production-ready.
