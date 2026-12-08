CREATE SCHEMA IF NOT EXISTS dbo;
ALTER TABLE dbo.usuarios ADD COLUMN IF NOT EXISTS correo varchar(254);
ALTER TABLE dbo.usuarios ADD COLUMN IF NOT EXISTS correo_verificado_en timestamptz;
ALTER TABLE dbo.usuarios ADD COLUMN IF NOT EXISTS credenciales_activadas_en timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS ux_usuarios_correo_lower ON dbo.usuarios (lower(correo))
  WHERE correo IS NOT NULL AND correo <> '';
CREATE TABLE IF NOT EXISTS dbo.auth_email_challenges (
  id uuid PRIMARY KEY,
  id_usuario integer NOT NULL REFERENCES dbo.usuarios(id_usuario) ON DELETE CASCADE,
  correo_destino varchar(254) NOT NULL,
  codigo_hash char(64) NOT NULL,
  expira_en timestamptz NOT NULL,
  intentos smallint NOT NULL DEFAULT 0 CHECK (intentos BETWEEN 0 AND 5),
  reenvios smallint NOT NULL DEFAULT 0 CHECK (reenvios BETWEEN 0 AND 3),
  creado_en timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultimo_envio timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  consumido_en timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_auth_email_challenges_pending_user ON dbo.auth_email_challenges (id_usuario)
  WHERE consumido_en IS NULL;
CREATE INDEX IF NOT EXISTS ix_auth_email_challenges_user_created ON dbo.auth_email_challenges (id_usuario, creado_en DESC);

CREATE TABLE IF NOT EXISTS dbo.auth_sessions (
  id uuid PRIMARY KEY,
  id_usuario integer NOT NULL REFERENCES dbo.usuarios(id_usuario) ON DELETE CASCADE,
  refresh_hash char(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_activity timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CONSTRAINT uq_auth_sessions_refresh_hash UNIQUE (refresh_hash)
);
CREATE INDEX IF NOT EXISTS ix_auth_sessions_user_created ON dbo.auth_sessions (id_usuario, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_auth_sessions_expiry ON dbo.auth_sessions (expires_at);

CREATE TABLE IF NOT EXISTS dbo.auth_account_tokens (
  id uuid PRIMARY KEY,
  id_usuario integer NOT NULL REFERENCES dbo.usuarios(id_usuario) ON DELETE CASCADE,
  token_hash char(64) NOT NULL UNIQUE,
  proposito varchar(24) NOT NULL CHECK (proposito IN ('ACTIVACION', 'RECUPERACION')),
  expira_en timestamptz NOT NULL,
  creado_en timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  consumido_en timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_auth_account_tokens_pending_user_purpose
  ON dbo.auth_account_tokens (id_usuario, proposito) WHERE consumido_en IS NULL;
CREATE INDEX IF NOT EXISTS ix_auth_account_tokens_user_created
  ON dbo.auth_account_tokens (id_usuario, creado_en DESC);
