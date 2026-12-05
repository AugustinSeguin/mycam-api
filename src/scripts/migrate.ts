import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "../config/database";
import { logger } from "../config/logger";

/**
 * Migrations SQL versionnées et appliquées une seule fois, dans l'ordre,
 * chacune dans sa transaction (remplace initDb.ts).
 */
const MIGRATIONS_DIR = path.resolve(__dirname, "../db/migrations");

const run = async (): Promise<void> => {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);

    const { rows } = await client.query<{ name: string }>("SELECT name FROM schema_migrations");
    const applied = new Set(rows.map((row) => row.name));
    const files = (await readdir(MIGRATIONS_DIR)).filter((file) => file.endsWith(".sql")).sort();

    for (const file of files.filter((name) => !applied.has(name))) {
      const sql = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
        await client.query("COMMIT");
        logger.info({ migration: file }, "Migration appliquée");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
    logger.info("Base de données à jour");
  } finally {
    client.release();
    await pool.end();
  }
};

run().catch((error) => {
  logger.fatal({ err: error }, "Échec des migrations");
  process.exit(1);
});
