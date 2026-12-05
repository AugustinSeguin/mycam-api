import { Pool } from "pg";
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
