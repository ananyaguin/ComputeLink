-- One current invitation credential per session. Lookup is by hash, not by the raw token.
CREATE UNIQUE INDEX idx_sessions_join_token_hash ON sessions (join_token_hash);
