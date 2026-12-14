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

HTTPS, a public WebSocket proxy, and a shared rate-limit store are not configured by default. Do not call an unproxied compose stack production-ready.

## Public / phone access (required for HTTPS invitations)

Browsers on phones reject `http://` links when the OS or chat app forces HTTPS, and they cannot open `localhost` URLs generated on a laptop. Configure:

| Variable | Where | Purpose |
| --- | --- | --- |
| `COMPUTELINK_PUBLIC_FRONTEND_URL` | Java / compose | Invitation links use this origin (e.g. `https://compute.example.com`) instead of `http://LAN:5173`. |
| `COMPUTELINK_CORS_ORIGINS` | Java | Extra allowed origins, comma-separated (e.g. `https://compute.example.com`). HTTPS LAN/`*.nip.io` patterns are already included. |
| `SWARM_LAN_IP` | Java | LAN IP embedded when no public frontend URL is set. Never leave this as `127.0.0.1` for phone testing. |
| `VITE_PUBLIC_FRONTEND_URL` | Frontend build | Owner share/QR rewrite to the public UI origin. |
| `VITE_PUBLIC_BACKEND_URL` | Frontend build | Absolute Java origin when UI and API are on different hosts. |
| `VITE_BACKEND_SAME_ORIGIN` | Frontend build | Set `1` when nginx (or another proxy) serves `/api` and `/ws` on the same origin as the SPA (compose frontend image default). |
| `VITE_PUBLIC_AI_URL` | Frontend build | Absolute prediction-service origin when not reachable via page host + AI port. |

Put TLS on a reverse proxy in front of the published ports. The Spring Boot process does not terminate HTTPS. After TLS is live, regenerate invitation links so they are `https://` public URLs — never `localhost`.

## Render production

See [`RENDER.md`](RENDER.md) and the Blueprint [`render.yaml`](render.yaml). Private MySQL/Java/AI plus a public nginx frontend require a paid Render plan for private services and disks.
