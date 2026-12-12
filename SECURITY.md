# Security

Passwords are hashed with BCrypt and are not returned. Login, master, worker, and invitation secrets are stored as SHA-256 hashes. Logout deletes the login token row.

Owner actions require the master token for that session. Contributor actions require a user token plus a membership that has not been removed. Worker actions require the worker token, and a worker who has left is rejected. WebSocket connections close with 4401 when the master token, worker token, or user membership is invalid.

Account registration and login are limited to 30 requests a minute per address. The counter is one MySQL row keyed by a hash of the address, so a second coordinator shares it. Request bodies already have a size cap; result bodies have a larger cap for tile pixels.

Java does not trust a browser's claimed CPU percentage, a checkpoint prefix, or an AI score that falls outside the allowed ranges. A result from the wrong attempt is ignored. Replaying the same accepted value does not overwrite it.

If `COMPUTELINK_AI_TOKEN` is set, Java sends it as `X-Ai-Token` and the prediction service rejects other callers except `GET /v1/health`. Leave port 8001 off the public network either way. The compose file does not publish it. Training from the dashboard goes through Java and requires the master token. Local development leaves the token empty, so the existing service on port 8001 keeps answering.

CORS stays limited to the configured frontend origins. Do not put tokens in frontend logs. Invitation links still contain the invitation secret in the path, which is how a contributor opens them. They are not login credentials.
