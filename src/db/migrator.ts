import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Pool } from "pg";
import { logger } from "../config/logger";

const MIGRATIONS_DIR = path.resolve(__dirname, "migrations");

/**
 * Applique, dans l'ordre alphabétique et une seule fois, les fichiers `db/migrations/*.sql`,
 * chacun dans sa transaction. Pour faire évoluer le schéma : ajouter `00N_description.sql`,
 * ne jamais modifier une migration déjà déployée.
 */
export const runMigrations = async (pool: Pool): Promise<string[]> => {
  const client = await pool.connect();
  const appliedNow: string[] = [];
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    const { rows } = await client.query<{ name: string }>("SELECT name FROM schema_migrations");
    const alreadyApplied = new Set(rows.map((row) => row.name));
    const pending = (await readdir(MIGRATIONS_DIR))
      .filter((file) => file.endsWith(".sql") && !alreadyApplied.has(file))
      .sort();

    for (const file of pending) {
      const sql = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
      logger.info({ migration: file }, "Migration appliquée");
      appliedNow.push(file);
    }
    return appliedNow;
  } finally {
    client.release();
  }
};
