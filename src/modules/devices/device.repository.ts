import { pool, type Queryable } from "../../config/database";

export interface DeviceRecord {
  cameraId: number;
  deviceId: string;
  name: string;
  secretHash: string;
}

/** Accès SQL à la table `cameras` côté devices (identité, présence, révocation). */
export const deviceRepository = {
  async insertProvisioned(
    device: { deviceId: string; secretHash: string; pairingCodeHash: string },
    db: Queryable = pool,
  ): Promise<number> {
    const { rows } = await db.query<{ id: number }>(
      `INSERT INTO cameras (name, device_id, secret_hash, pairing_code_hash)
       VALUES ('Nouvelle caméra', $1, $2, $3) RETURNING id`,
      [device.deviceId, device.secretHash, device.pairingCodeHash],
    );
    return rows[0].id;
  },

  async findActiveByDeviceId(deviceId: string, db: Queryable = pool): Promise<DeviceRecord | null> {
    const { rows } = await db.query<DeviceRecord>(
      `SELECT id AS "cameraId", device_id AS "deviceId", name, secret_hash AS "secretHash"
       FROM cameras WHERE device_id = $1 AND revoked_at IS NULL`,
      [deviceId],
    );
    return rows[0] ?? null;
  },

  /** Met à jour la présence ; false si la caméra a été révoquée entre-temps. */
  async markSeen(cameraId: number, firmwareVersion: string | null, db: Queryable = pool): Promise<boolean> {
    const { rowCount } = await db.query(
      `UPDATE cameras SET last_seen_at = now(), firmware_version = COALESCE($2, firmware_version)
       WHERE id = $1 AND revoked_at IS NULL`,
      [cameraId, firmwareVersion],
    );
    return Boolean(rowCount);
  },

  async revoke(deviceId: string, db: Queryable = pool): Promise<boolean> {
    const { rowCount } = await db.query(
      `UPDATE cameras SET revoked_at = now() WHERE device_id = $1 AND revoked_at IS NULL`,
      [deviceId],
    );
    return Boolean(rowCount);
  },

  async findName(cameraId: number, db: Queryable = pool): Promise<string | null> {
    const { rows } = await db.query<{ name: string }>(`SELECT name FROM cameras WHERE id = $1`, [cameraId]);
    return rows[0]?.name ?? null;
  },
};
