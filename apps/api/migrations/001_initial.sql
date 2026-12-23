CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL CHECK (email = lower(email)) UNIQUE,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- One AWS account + region the user has connected through a limited IAM role.
-- No AWS secret is ever stored: only the role's ARN and our external ID.
CREATE TABLE aws_connections (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name            text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  region          text NOT NULL,
  external_id     uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  role_arn        text CHECK (role_arn ~ '^arn:aws[a-z-]*:iam::[0-9]{12}:role/.+$'),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'connected', 'error')),
  last_checked_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  CHECK (status <> 'connected' OR role_arn IS NOT NULL)
);
CREATE INDEX aws_connections_user_idx ON aws_connections (user_id);

-- The two-column foreign keys below mean a server or log source can never
-- point at a parent that belongs to a different user, even if app code has a bug.
CREATE TABLE servers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL,
  connection_id uuid NOT NULL,
  instance_id   text NOT NULL CHECK (instance_id ~ '^i-[0-9a-f]{8,17}$'),
  name          text NOT NULL DEFAULT '',
  is_online     boolean NOT NULL DEFAULT false,
  last_seen_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  UNIQUE (connection_id, instance_id),
  FOREIGN KEY (connection_id, user_id) REFERENCES aws_connections (id, user_id) ON DELETE CASCADE
);
CREATE INDEX servers_user_idx ON servers (user_id);

-- log_path is for display only. The real path is fixed inside the SSM document
-- in the user's own AWS account, so changing this row cannot read another file.
CREATE TABLE log_sources (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL,
  server_id     uuid NOT NULL UNIQUE, -- one log file per server in week 1
  document_name text NOT NULL,
  log_path      text NOT NULL CHECK (log_path LIKE '/%'),
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (server_id, user_id) REFERENCES servers (id, user_id) ON DELETE CASCADE
);
CREATE INDEX log_sources_user_idx ON log_sources (user_id);
