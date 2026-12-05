import { pool } from "../config/database";
import { logger } from "../config/logger";
import { emitToUsers } from "../realtime/userSocket";
import { cameraService, type DeviceIdentity } from "./cameraService";

/**
 * Enregistrement et diffusion des alertes de mouvement.
 * Plafond côté serveur (RG-07, audit M6) : un device compromis ou bavard ne peut
 * ni remplir la base, ni inonder les téléphones.
 */
const MIN_INTERVAL_MS = 5_000;
const MAX_PER_HOUR = 30;
const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

const history = new Map<number, number[]>();

const acceptRate = (cameraId: number, now: number): boolean => {
  const recent = (history.get(cameraId) ?? []).filter((at) => now - at < 60 * 60 * 1000);
  const last = recent.at(-1);
  if ((last !== undefined && now - last < MIN_INTERVAL_MS) || recent.length >= MAX_PER_HOUR) {
    history.set(cameraId, recent);
    return false;
  }
  recent.push(now);
  history.set(cameraId, recent);
  return true;
};

/** Horodatage du device accepté s'il est plausible, sinon heure serveur. */
const resolveTimestamp = (deviceUnixSeconds: unknown, now: number): Date => {
  if (typeof deviceUnixSeconds === "number" && Number.isFinite(deviceUnixSeconds)) {
    const ms = deviceUnixSeconds * 1000;
    if (Math.abs(ms - now) < MAX_CLOCK_SKEW_MS) return new Date(ms);
  }
  return new Date(now);
};

export const notificationService = {
  async recordMotion(device: DeviceIdentity, deviceTimestamp: unknown): Promise<void> {
    const now = Date.now();
    if (!acceptRate(device.cameraId, now)) {
      logger.debug({ cameraId: device.cameraId }, "Alerte ignorée (limite de fréquence)");
      return;
    }

    const { rows } = await pool.query<{ id: number; created_at: Date }>(
      `INSERT INTO notifications (camera_id, type, message, created_at)
       VALUES ($1, 'motion', 'Mouvement détecté', $2) RETURNING id, created_at`,
      [device.cameraId, resolveTimestamp(deviceTimestamp, now)]
    );

    const { rows: camera } = await pool.query<{ name: string }>(`SELECT name FROM cameras WHERE id = $1`, [
      device.cameraId,
    ]);

    emitToUsers(await cameraService.alertRecipients(device.cameraId), "notification", {
      id: rows[0].id,
      cameraId: device.cameraId,
      cameraName: camera[0]?.name ?? device.name,
      type: "motion",
      message: "Mouvement détecté",
      createdAt: rows[0].created_at,
    });
  },

  async listForCamera(cameraId: number, limit: number, before?: Date) {
    const { rows } = await pool.query(
      `SELECT id, type, message, created_at AS "createdAt" FROM notifications
       WHERE camera_id = $1 AND ($2::timestamptz IS NULL OR created_at < $2)
       ORDER BY created_at DESC LIMIT $3`,
      [cameraId, before ?? null, limit]
    );
    return rows;
  },
};
