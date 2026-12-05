import http from "node:http";
import { createApp } from "./app";
import { env } from "./config/env";
import { pool } from "./config/database";
import { logger } from "./config/logger";
import { initDeviceGateway } from "./devices/deviceGateway";
import { initUserSocket } from "./realtime/userSocket";

const server = http.createServer(createApp());

initUserSocket(server);
initDeviceGateway(server);

// Par défaut l'API n'écoute qu'en local : Nginx (TLS) est le seul point d'entrée public.
server.listen(env.PORT, env.HOST, () => {
  logger.info(`API démarrée sur http://${env.HOST}:${env.PORT}`);
});

const shutdown = (signal: string) => {
  logger.info({ signal }, "Arrêt en cours");
  server.close(() => {
    void pool.end().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
