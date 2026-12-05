import { pool } from "../config/database";
import { runMigrations } from "../db/migrator";
import { runScript } from "./cli";

/** `npm run db:migrate` (prod, depuis dist) ou `npm run dev:migrate` (local). */
runScript(async () => {
  const applied = await runMigrations(pool);
  process.stderr.write(applied.length ? `${applied.length} migration(s) appliquée(s).\n` : "Base déjà à jour.\n");
});
