-- 003: plan Pro. Compras (vía Shopify o concedidas a mano), metas de ahorro y contenido exclusivo.

-- Cada compra o concesión da acceso Pro durante un periodo. Se guardan por email para que
-- una compra hecha antes de crear la cuenta se aplique al registrarse con ese email.
CREATE TABLE pro_purchases (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  plan          text NOT NULL CHECK (plan IN ('mensual', 'anual', 'manual')),
  source        text NOT NULL CHECK (source IN ('shopify', 'admin')),
  order_id      text,                    -- id del pedido en Shopify
  order_name    text,                    -- número visible del pedido (#1001)
  line_item_id  text,
  amount_cents  bigint CHECK (amount_cents IS NULL OR amount_cents >= 0),
  currency      text,
  status        text NOT NULL DEFAULT 'activa' CHECK (status IN ('activa', 'reembolsada', 'cancelada', 'revocada')),
  paid_at       timestamptz NOT NULL DEFAULT now(),
  period_start  timestamptz NOT NULL,
  period_end    timestamptz NOT NULL,
  note          text CHECK (note IS NULL OR char_length(note) <= 300),
  created_by    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end > period_start)
);
CREATE UNIQUE INDEX pro_purchases_line_idx ON pro_purchases (order_id, line_item_id) WHERE order_id IS NOT NULL;
CREATE INDEX pro_purchases_email_idx ON pro_purchases (email, status, period_end DESC);

-- Avisos de Shopify ya procesados (evita aplicar dos veces el mismo pago).
CREATE TABLE shopify_events (
  webhook_id  text PRIMARY KEY,
  topic       text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

-- Metas de ahorro guiadas (Pro).
CREATE TABLE savings_goals (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  target_cents bigint NOT NULL CHECK (target_cents > 0 AND target_cents <= 100000000),
  deadline     date,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX savings_goals_user_idx ON savings_goals (user_id, created_at);

CREATE TABLE goal_deposits (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id      uuid NOT NULL REFERENCES savings_goals(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_cents bigint NOT NULL CHECK (amount_cents <> 0 AND abs(amount_cents) <= 100000000),
  occurred_on  date NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX goal_deposits_goal_idx ON goal_deposits (goal_id, occurred_on);

-- Contenido exclusivo para Pro y nuevo tipo «curso».
ALTER TABLE content_items ADD COLUMN pro boolean NOT NULL DEFAULT false;
ALTER TABLE content_items DROP CONSTRAINT content_items_type_check;
ALTER TABLE content_items ADD CONSTRAINT content_items_type_check CHECK (type IN ('articulo', 'recurso', 'faq', 'curso'));
