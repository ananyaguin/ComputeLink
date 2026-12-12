# Security

Passwords are hashed with BCrypt and are not returned. Login, master, worker, and invitation secrets are stored as SHA-256 hashes. Logout deletes the login token row.

Owner actions require the master token for that session. Contributor actions require a user token plus a membership that has not been removed. Worker actions require the worker token, and a worker who has left is rejected. WebSocket connections close with 4401 when the master token, worker token, or user membership is invalid.

Account registration and login are rate limited in memory to 30 requests a minute per address. That limit is per coordinator process. Request bodies already have a size cap; result bodies have a larger cap for tile pixels.

Java does not trust a browser's claimed CPU percentage, a checkpoint prefix, or an AI score that falls outside the allowed ranges. A result from the wrong attempt is ignored. Replaying the same accepted value does not overwrite it.

The prediction service has no authentication of its own. Do not expose port 8001 on a public network. Training from the dashboard goes through Java and requires the master token.

CORS stays limited to the configured frontend origins. Do not put tokens in frontend logs. Invitation links still contain the invitation secret in the path, which is how a contributor opens them. They are not login credentials.
