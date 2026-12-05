import { pool, type Queryable } from "../../config/database";

export interface NotificationRecord {
  id: number;
  type: string;
  message: string;
  createdAt: Date;
}

export const notificationRepository = {
  async insert(
    notification: { cameraId: number; type: string; message: string; createdAt: Date },
    db: Queryable = pool,
  ): Promise<NotificationRecord> {
    const { rows } = await db.query<NotificationRecord>(
      `INSERT INTO notifications (camera_id, type, message, created_at) VALUES ($1, $2, $3, $4)
       RETURNING id, type, message, created_at AS "createdAt"`,
      [notification.cameraId, notification.type, notification.message, notification.createdAt],
    );
    return rows[0];
  },

  async listForCamera(
    cameraId: number,
    limit: number,
    before?: Date,
    db: Queryable = pool,
  ): Promise<NotificationRecord[]> {
    const { rows } = await db.query<NotificationRecord>(
      `SELECT id, type, message, created_at AS "createdAt" FROM notifications
       WHERE camera_id = $1 AND ($2::timestamptz IS NULL OR created_at < $2)
       ORDER BY created_at DESC LIMIT $3`,
      [cameraId, before ?? null, limit],
    );
    return rows;
  },

  async deleteForCamera(cameraId: number, db: Queryable = pool): Promise<void> {
    await db.query(`DELETE FROM notifications WHERE camera_id = $1`, [cameraId]);
  },
};
