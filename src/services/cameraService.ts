import { z } from "zod";
import { pool } from "../config/database";
import { AppError } from "../http/errors";
import { generateDeviceId, generateHumanCode, generateSecret, hmac, normalizeHumanCode, safeEqual } from "../security/crypto";

export type CameraRole = "owner" | "viewer";

/** Caméra vue par un utilisateur qui y a accès. */
export interface CameraRecord {
  id: number;
  name: string;
  deviceId: string;
  role: CameraRole;
  alertsEnabled: boolean;
  lastSeenAt: Date | null;
}

/** Identité d'un device authentifié. */
export interface DeviceIdentity {
  cameraId: number;
  deviceId: string;
  name: string;
}

export interface ProvisionedDevice {
  cameraId: number;
  deviceId: string;
  deviceSecret: string;
  pairingCode: string;
}

export const cameraNameSchema = z.string().trim().min(1, "Le nom est obligatoire.").max(60);
const uuidSchema = z.string().uuid();

const CAMERA_COLUMNS = `
  c.id, c.name, c.device_id AS "deviceId", uc.role,
  uc.alerts_enabled AS "alertsEnabled", c.last_seen_at AS "lastSeenAt"`;

const invalidPairingCode = () =>
  new AppError(400, "INVALID_PAIRING_CODE", "Code d'appairage invalide ou caméra déjà associée à un compte.");

export const cameraService = {
  async listForUser(userId: number): Promise<CameraRecord[]> {
    const { rows } = await pool.query<CameraRecord>(
      `SELECT ${CAMERA_COLUMNS}
       FROM cameras c JOIN user_cameras uc ON uc.camera_id = c.id
       WHERE uc.user_id = $1 AND c.revoked_at IS NULL
       ORDER BY uc.created_at`,
      [userId]
    );
    return rows;
  },

  async findForUser(cameraId: number, userId: number): Promise<CameraRecord | null> {
    if (!Number.isInteger(cameraId)) return null;
    const { rows } = await pool.query<CameraRecord>(
      `SELECT ${CAMERA_COLUMNS}
       FROM cameras c JOIN user_cameras uc ON uc.camera_id = c.id
       WHERE c.id = $1 AND uc.user_id = $2 AND c.revoked_at IS NULL`,
      [cameraId, userId]
    );
    return rows[0] ?? null;
  },

  /**
   * Appairage (audit H2) : seul le détenteur du code imprimé sur l'étiquette peut
   * revendiquer une caméra, et uniquement si elle n'a pas déjà de propriétaire.
   */
  async pair(userId: number, rawCode: string, name: string): Promise<CameraRecord> {
    const codeHash = hmac(normalizeHumanCode(rawCode));
    let cameraId: number;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query<{ id: number }>(
        `SELECT id FROM cameras WHERE pairing_code_hash = $1 AND revoked_at IS NULL FOR UPDATE`,
        [codeHash]
      );
      const camera = rows[0];
      if (!camera) throw invalidPairingCode();
      cameraId = camera.id;

      const owned = await client.query(`SELECT 1 FROM user_cameras WHERE camera_id = $1`, [camera.id]);
      if (owned.rowCount) throw invalidPairingCode();

      await client.query(`UPDATE cameras SET name = $1 WHERE id = $2`, [cameraNameSchema.parse(name), camera.id]);
      await client.query(`INSERT INTO user_cameras (user_id, camera_id, role) VALUES ($1, $2, 'owner')`, [
        userId,
        camera.id,
      ]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return (await this.findForUser(cameraId, userId))!;
  },

  /**
   * Retire la caméra du compte (RG-04). Le propriétaire qui part transmet la propriété
   * au plus ancien utilisateur restant ; sans utilisateur restant, l'historique est effacé
   * et le code d'appairage de l'étiquette redevient utilisable.
   */
  async leave(userId: number, cameraId: number): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const removed = await client.query<{ role: CameraRole }>(
        `DELETE FROM user_cameras WHERE user_id = $1 AND camera_id = $2 RETURNING role`,
        [userId, cameraId]
      );
      if (removed.rows[0]?.role === "owner") {
        const promoted = await client.query(
          `UPDATE user_cameras SET role = 'owner'
           WHERE (user_id, camera_id) = (
             SELECT user_id, camera_id FROM user_cameras WHERE camera_id = $1 ORDER BY created_at LIMIT 1)`,
          [cameraId]
        );
        if (!promoted.rowCount) {
          await client.query(`DELETE FROM notifications WHERE camera_id = $1`, [cameraId]);
        }
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  async setAlertsEnabled(userId: number, cameraId: number, enabled: boolean): Promise<void> {
    await pool.query(`UPDATE user_cameras SET alerts_enabled = $1 WHERE user_id = $2 AND camera_id = $3`, [
      enabled,
      userId,
      cameraId,
    ]);
  },

  async rename(cameraId: number, name: string): Promise<void> {
    await pool.query(`UPDATE cameras SET name = $1 WHERE id = $2`, [cameraNameSchema.parse(name), cameraId]);
  },

  /** Utilisateurs à prévenir d'une alerte (alertes activées uniquement). */
  async alertRecipients(cameraId: number): Promise<number[]> {
    const { rows } = await pool.query<{ user_id: number }>(
      `SELECT user_id FROM user_cameras WHERE camera_id = $1 AND alerts_enabled`,
      [cameraId]
    );
    return rows.map((row) => row.user_id);
  },

  async members(cameraId: number): Promise<number[]> {
    const { rows } = await pool.query<{ user_id: number }>(`SELECT user_id FROM user_cameras WHERE camera_id = $1`, [
      cameraId,
    ]);
    return rows.map((row) => row.user_id);
  },

  // --- Côté device -------------------------------------------------------

  /** Un secret par caméra, seul son HMAC est stocké (audit C4). */
  async provision(): Promise<ProvisionedDevice> {
    const device = {
      deviceId: generateDeviceId(),
      deviceSecret: generateSecret(),
      pairingCode: generateHumanCode(),
    };
    const { rows } = await pool.query<{ id: number }>(
      `INSERT INTO cameras (name, device_id, secret_hash, pairing_code_hash)
       VALUES ('Nouvelle caméra', $1, $2, $3) RETURNING id`,
      [device.deviceId, hmac(device.deviceSecret), hmac(normalizeHumanCode(device.pairingCode))]
    );
    return { cameraId: rows[0].id, ...device };
  },

  async authenticateDevice(deviceId: string, secret: string): Promise<DeviceIdentity | null> {
    if (!uuidSchema.safeParse(deviceId).success || !secret) return null;
    const { rows } = await pool.query<DeviceIdentity & { secretHash: string }>(
      `SELECT id AS "cameraId", device_id AS "deviceId", name, secret_hash AS "secretHash"
       FROM cameras WHERE device_id = $1 AND revoked_at IS NULL`,
      [deviceId]
    );
    const row = rows[0];
    if (!row || !safeEqual(hmac(secret), row.secretHash)) return null;
    return { cameraId: row.cameraId, deviceId: row.deviceId, name: row.name };
  },

  /** Met à jour la présence ; retourne false si la caméra a été révoquée entre-temps. */
  async markSeen(cameraId: number, firmwareVersion?: string): Promise<boolean> {
    const result = await pool.query(
      `UPDATE cameras SET last_seen_at = now(), firmware_version = COALESCE($2, firmware_version)
       WHERE id = $1 AND revoked_at IS NULL`,
      [cameraId, firmwareVersion?.slice(0, 32) ?? null]
    );
    return Boolean(result.rowCount);
  },

  async revoke(deviceId: string): Promise<boolean> {
    const result = await pool.query(`UPDATE cameras SET revoked_at = now() WHERE device_id = $1 AND revoked_at IS NULL`, [
      deviceId,
    ]);
    return Boolean(result.rowCount);
  },
};
