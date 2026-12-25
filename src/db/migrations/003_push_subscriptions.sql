-- Notifications push (Web Push) : un abonnement par navigateur / téléphone et par utilisateur.
-- L'endpoint est unique : un même navigateur réutilisé par un autre compte est réattribué.
CREATE TABLE push_subscriptions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh VARCHAR(255) NOT NULL,
  auth VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_success_at TIMESTAMPTZ
);

CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id);
