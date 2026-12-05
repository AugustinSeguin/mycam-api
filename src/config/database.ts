import { Pool, type PoolClient } from "pg";
import { env } from "./env";
import { logger } from "./logger";

export const pool = new Pool({
  host: env.DB_HOST,
  port: env.DB_PORT,
  database: env.DB_NAME,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  max: 10,
});

pool.on("error", (err) => {
  logger.error({ err }, "Erreur inattendue sur une connexion PostgreSQL inactive");
});

/** Ce qui sait exécuter une requête : le pool, ou un client engagé dans une transaction. */
export type Queryable = Pick<PoolClient, "query">;

/** Exécute `work` dans une transaction ; rollback automatique en cas d'exception. */
export const withTransaction = async <T>(work: (client: PoolClient) => Promise<T>): Promise<T> => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};
