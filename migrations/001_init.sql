-- 001_init: usuarios, sesiones, categorías, movimientos y control de intentos.
-- Solo se guarda lo imprescindible: email, hash de la contraseña y los movimientos que el usuario anota.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  password_hash text NOT NULL,                       -- Argon2id, nunca la contraseña
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_format CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254)
);
CREATE UNIQUE INDEX users_email_key ON users (email);

-- Sesiones: en la cookie va un token aleatorio; en la base solo su hash SHA-256.
CREATE TABLE sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   bytea NOT NULL UNIQUE,
  csrf_token   text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

-- Categorías: las globales tienen user_id NULL; un usuario puede tener las suyas.
CREATE TABLE categories (
  id         serial PRIMARY KEY,
  user_id    uuid REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('ingreso', 'gasto')),
  name       text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX categories_unique ON categories (COALESCE(user_id, '00000000-0000-0000-0000-000000000000'::uuid), kind, lower(name));

INSERT INTO categories (kind, name) VALUES
  ('gasto', 'Vivienda'), ('gasto', 'Comida'), ('gasto', 'Transporte'), ('gasto', 'Ocio'),
  ('gasto', 'Suscripciones'), ('gasto', 'Ropa'), ('gasto', 'Estudios'), ('gasto', 'Salud'),
  ('gasto', 'Regalos'), ('gasto', 'Otros'),
  ('ingreso', 'Nómina'), ('ingreso', 'Beca'), ('ingreso', 'Paga'), ('ingreso', 'Trabajo puntual'),
  ('ingreso', 'Venta'), ('ingreso', 'Otros');

-- Movimientos: importes en céntimos (enteros) para evitar errores de redondeo.
CREATE TABLE transactions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('ingreso', 'gasto')),
  category_id  integer NOT NULL REFERENCES categories(id),
  concept      text NOT NULL CHECK (length(concept) BETWEEN 1 AND 60),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0 AND amount_cents <= 1000000000),
  occurred_on  date NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX transactions_user_date_idx ON transactions (user_id, occurred_on DESC);

-- Recuperación de contraseña: solo el hash del token, caduca en 1 hora y se usa una vez.
CREATE TABLE password_resets (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);
CREATE INDEX password_resets_user_idx ON password_resets (user_id);

-- Intentos de acceso para frenar fuerza bruta. La clave es un hash (de email o IP), no el dato en claro.
CREATE TABLE auth_attempts (
  id         bigserial PRIMARY KEY,
  key_hash   bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_attempts_key_idx ON auth_attempts (key_hash, created_at);
