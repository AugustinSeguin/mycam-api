import { pool, type Queryable } from "../../config/database";

export type CameraRole = "owner" | "viewer";

/** Caméra telle que la voit un utilisateur qui y a accès. */
export interface CameraRecord {
  id: number;
  name: string;
  deviceId: string;
  role: CameraRole;
  alertsEnabled: boolean;
  lastSeenAt: Date | null;
}

const MEMBER_VIEW = `
  SELECT c.id, c.name, c.device_id AS "deviceId", uc.role,
         uc.alerts_enabled AS "alertsEnabled", c.last_seen_at AS "lastSeenAt"
  FROM cameras c JOIN user_cameras uc ON uc.camera_id = c.id
  WHERE c.revoked_at IS NULL`;

/** Accès SQL aux tables `cameras` / `user_cameras` côté utilisateurs. */
export const cameraRepository = {
  async listForUser(userId: number, db: Queryable = pool): Promise<CameraRecord[]> {
    const { rows } = await db.query<CameraRecord>(`${MEMBER_VIEW} AND uc.user_id = $1 ORDER BY uc.created_at`, [
      userId,
    ]);
    return rows;
  },

  async findForUser(cameraId: number, userId: number, db: Queryable = pool): Promise<CameraRecord | null> {
    const { rows } = await db.query<CameraRecord>(`${MEMBER_VIEW} AND c.id = $1 AND uc.user_id = $2`, [
      cameraId,
      userId,
    ]);
    return rows[0] ?? null;
  },

  /** Verrouille la caméra correspondant au code (transaction requise). */
  async lockByPairingCodeHash(codeHash: string, db: Queryable): Promise<number | null> {
    const { rows } = await db.query<{ id: number }>(
      `SELECT id FROM cameras WHERE pairing_code_hash = $1 AND revoked_at IS NULL FOR UPDATE`,
      [codeHash],
    );
    return rows[0]?.id ?? null;
  },

  /** Verrouille la caméra active portant cet identifiant de device (transaction requise). */
  async lockByDeviceId(deviceId: string, db: Queryable): Promise<number | null> {
    const { rows } = await db.query<{ id: number }>(
      `SELECT id FROM cameras WHERE device_id = $1 AND revoked_at IS NULL FOR UPDATE`,
      [deviceId],
    );
    return rows[0]?.id ?? null;
  },

  async hasMembers(cameraId: number, db: Queryable = pool): Promise<boolean> {
    const { rowCount } = await db.query(`SELECT 1 FROM user_cameras WHERE camera_id = $1 LIMIT 1`, [cameraId]);
    return Boolean(rowCount);
  },

  async addMember(userId: number, cameraId: number, role: CameraRole, db: Queryable = pool): Promise<void> {
    await db.query(`INSERT INTO user_cameras (user_id, camera_id, role) VALUES ($1, $2, $3)`, [userId, cameraId, role]);
  },

  /** Retire le lien utilisateur/caméra ; retourne le rôle qu'avait l'utilisateur. */
  async removeMember(userId: number, cameraId: number, db: Queryable = pool): Promise<CameraRole | null> {
    const { rows } = await db.query<{ role: CameraRole }>(
      `DELETE FROM user_cameras WHERE user_id = $1 AND camera_id = $2 RETURNING role`,
      [userId, cameraId],
    );
    return rows[0]?.role ?? null;
  },

  /** Promeut propriétaire le plus ancien membre restant ; false s'il n'en reste aucun. */
  async promoteOldestMember(cameraId: number, db: Queryable = pool): Promise<boolean> {
    const { rowCount } = await db.query(
      `UPDATE user_cameras SET role = 'owner'
       WHERE (user_id, camera_id) = (
         SELECT user_id, camera_id FROM user_cameras WHERE camera_id = $1 ORDER BY created_at LIMIT 1)`,
      [cameraId],
    );
    return Boolean(rowCount);
  },

  async rename(cameraId: number, name: string, db: Queryable = pool): Promise<void> {
    await db.query(`UPDATE cameras SET name = $1 WHERE id = $2`, [name, cameraId]);
  },

  async setAlertsEnabled(userId: number, cameraId: number, enabled: boolean, db: Queryable = pool): Promise<void> {
    await db.query(`UPDATE user_cameras SET alerts_enabled = $1 WHERE user_id = $2 AND camera_id = $3`, [
      enabled,
      userId,
      cameraId,
    ]);
  },

  async memberIds(cameraId: number, options: { alertsOnly?: boolean } = {}, db: Queryable = pool): Promise<number[]> {
    const { rows } = await db.query<{ userId: number }>(
      `SELECT user_id AS "userId" FROM user_cameras WHERE camera_id = $1 AND ($2::boolean IS FALSE OR alerts_enabled)`,
      [cameraId, options.alertsOnly ?? false],
    );
    return rows.map((row) => row.userId);
  },
};
