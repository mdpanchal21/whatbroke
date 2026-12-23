-- Only a hash of the session token is stored, so a leaked database can't be used to log in.
CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

-- One connection = one CloudFormation stack = one log path. The path and command
-- therefore belong to the connection, and log_sources (never used) is not needed.
DROP TABLE log_sources;
ALTER TABLE aws_connections
  ADD COLUMN kind text NOT NULL DEFAULT 'aws' CHECK (kind IN ('aws', 'demo')),
  ADD COLUMN document_name text,
  ADD COLUMN log_path text CHECK (log_path LIKE '/%'),
  DROP CONSTRAINT aws_connections_check,
  ADD CONSTRAINT aws_connections_connected_is_complete CHECK (
    status <> 'connected' OR kind = 'demo'
    OR (role_arn IS NOT NULL AND document_name IS NOT NULL AND log_path IS NOT NULL)
  );
