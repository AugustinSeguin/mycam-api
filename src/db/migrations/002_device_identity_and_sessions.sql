-- Audit C2, C4, H1, H2, M1 : identité propre à chaque caméra, appairage par code,
-- suppression de l'IP déclarée par le device, révocation des sessions.
--
-- ⚠️ Les caméras existantes n'ont pas de secret propre : elles sont supprimées
-- et doivent être reprovisionnées (npm run device:provision) puis reflashées.

DELETE FROM cameras;

ALTER TABLE cameras
  DROP COLUMN IF EXISTS cam_key,
  DROP COLUMN IF EXISTS ip_address,
  ADD COLUMN device_id UUID NOT NULL UNIQUE,
  ADD COLUMN secret_hash CHAR(64) NOT NULL,
  ADD COLUMN pairing_code_hash CHAR(64) NOT NULL UNIQUE,
  ADD COLUMN last_seen_at TIMESTAMPTZ,
  ADD COLUMN firmware_version VARCHAR(32),
  ADD COLUMN revoked_at TIMESTAMPTZ,
  ALTER COLUMN name TYPE VARCHAR(60);

ALTER TABLE users
  ADD COLUMN role VARCHAR(20) NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;

ALTER TABLE user_cameras
  ADD COLUMN role VARCHAR(20) NOT NULL DEFAULT 'viewer' CHECK (role IN ('owner', 'viewer')),
  ADD COLUMN alerts_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Un seul propriétaire par caméra.
CREATE UNIQUE INDEX user_cameras_single_owner ON user_cameras (camera_id) WHERE role = 'owner';

-- Bornes de taille (audit M6).
ALTER TABLE notifications
  ALTER COLUMN type TYPE VARCHAR(32),
  ALTER COLUMN message TYPE VARCHAR(280);

CREATE INDEX IF NOT EXISTS notifications_camera_created_idx ON notifications (camera_id, created_at DESC);
