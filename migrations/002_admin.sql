-- 002: panel de administración. Roles, estado de cuenta, contenido educativo,
-- solicitudes de privacidad, auditoría, errores técnicos y contadores agregados.

-- Roles disponibles. "admin" está reservado a la cuenta técnica Admin (ADMIN_PASSWORD en Railway).
CREATE TABLE roles (
  name        text PRIMARY KEY,
  description text NOT NULL
);
INSERT INTO roles (name, description) VALUES
  ('usuario', 'Usa la web y su propio panel. Sin acceso a la administración.'),
  ('editor',  'Puede entrar en la administración solo para gestionar contenido educativo.'),
  ('admin',   'Acceso completo a la administración.');

ALTER TABLE users
  ADD COLUMN role          text NOT NULL DEFAULT 'usuario' REFERENCES roles(name),
  ADD COLUMN status        text NOT NULL DEFAULT 'activa' CHECK (status IN ('activa', 'desactivada')),
  ADD COLUMN last_login_at timestamptz;
CREATE INDEX users_created_idx ON users (created_at);

-- Sesiones de administración: separadas de las de usuario, más cortas y con caducidad por inactividad.
CREATE TABLE admin_sessions (
  id           bigserial PRIMARY KEY,
  token_hash   bytea NOT NULL UNIQUE,
  csrf_token   text NOT NULL,
  actor        text NOT NULL,            -- 'Admin' o el email de un editor
  role         text NOT NULL REFERENCES roles(name),
  user_id      uuid REFERENCES users(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);

-- Contenido educativo: artículos, recursos y preguntas frecuentes. Texto plano (nunca HTML).
CREATE TABLE content_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type        text NOT NULL CHECK (type IN ('articulo', 'recurso', 'faq')),
  title       text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 140),
  summary     text CHECK (summary IS NULL OR char_length(summary) <= 300),
  body        text NOT NULL DEFAULT '' CHECK (char_length(body) <= 20000),
  url         text CHECK (url IS NULL OR (char_length(url) <= 500 AND url ~ '^https://')),
  status      text NOT NULL DEFAULT 'borrador' CHECK (status IN ('borrador', 'publicado')),
  created_by  text NOT NULL,
  updated_by  text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX content_items_type_status_idx ON content_items (type, status, updated_at DESC);

-- Solicitudes de privacidad (exportación, eliminación u otras) que gestiona la administración.
CREATE TABLE privacy_requests (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  email       text NOT NULL,
  type        text NOT NULL CHECK (type IN ('exportacion', 'eliminacion', 'otra')),
  message     text CHECK (message IS NULL OR char_length(message) <= 1000),
  status      text NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'en_curso', 'completada', 'rechazada')),
  admin_note  text CHECK (admin_note IS NULL OR char_length(admin_note) <= 1000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by text
);
CREATE INDEX privacy_requests_status_idx ON privacy_requests (status, created_at DESC);

-- Auditoría: accesos y acciones administrativas. Nunca se guardan contraseñas; la IP se guarda como hash.
CREATE TABLE audit_log (
  id         bigserial PRIMARY KEY,
  actor      text NOT NULL,
  action     text NOT NULL,
  target     text,
  details    jsonb,
  ip_hash    bytea,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_created_idx ON audit_log (created_at DESC);

-- Errores técnicos: solo código y ruta, sin datos de usuarios.
CREATE TABLE error_log (
  id         bigserial PRIMARY KEY,
  route      text NOT NULL,
  code       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX error_log_created_idx ON error_log (created_at DESC);

-- Uso de las herramientas: contadores diarios agregados, sin identificar a nadie.
CREATE TABLE usage_daily (
  day    date NOT NULL,
  metric text NOT NULL,
  count  integer NOT NULL DEFAULT 0,
  PRIMARY KEY (day, metric)
);
