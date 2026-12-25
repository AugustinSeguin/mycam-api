import { pool, type Queryable } from "../../config/database";

export interface PushSubscriptionRecord {
  id: number;
  userId: number;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface NewPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

const COLUMNS = `id, user_id AS "userId", endpoint, p256dh, auth`;

export const pushRepository = {
  /** Crée ou réattribue l'abonnement de ce navigateur (endpoint unique). */
  async upsert(userId: number, subscription: NewPushSubscription, db: Queryable = pool): Promise<void> {
    await db.query(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
      [userId, subscription.endpoint, subscription.p256dh, subscription.auth],
    );
  },

  /** Ne garde que les `keep` abonnements les plus récents de l'utilisateur. */
  async trimForUser(userId: number, keep: number, db: Queryable = pool): Promise<void> {
    await db.query(
      `DELETE FROM push_subscriptions WHERE user_id = $1 AND id NOT IN (
         SELECT id FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2)`,
      [userId, keep],
    );
  },

  async deleteByEndpoint(userId: number, endpoint: string, db: Queryable = pool): Promise<void> {
    await db.query(`DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2`, [userId, endpoint]);
  },

  async deleteForUser(userId: number, db: Queryable = pool): Promise<void> {
    await db.query(`DELETE FROM push_subscriptions WHERE user_id = $1`, [userId]);
  },

  async deleteByIds(ids: number[], db: Queryable = pool): Promise<void> {
    if (ids.length > 0) await db.query(`DELETE FROM push_subscriptions WHERE id = ANY($1::int[])`, [ids]);
  },

  async markSuccess(ids: number[], db: Queryable = pool): Promise<void> {
    if (ids.length > 0) {
      await db.query(`UPDATE push_subscriptions SET last_success_at = now() WHERE id = ANY($1::int[])`, [ids]);
    }
  },

  async listForUsers(userIds: number[], db: Queryable = pool): Promise<PushSubscriptionRecord[]> {
    if (userIds.length === 0) return [];
    const { rows } = await db.query<PushSubscriptionRecord>(
      `SELECT ${COLUMNS} FROM push_subscriptions WHERE user_id = ANY($1::int[])`,
      [userIds],
    );
    return rows;
  },
};
