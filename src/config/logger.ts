import pino from "pino";
import { env } from "./env";

/**
 * Logger structuré (pino). Les champs sensibles sont masqués même s'ils se retrouvent
 * accidentellement dans un objet journalisé. Sortie lisible en développement, JSON ailleurs.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: ["req.headers.authorization", "req.headers.cookie", "*.password", "*.token", "*.secret", "*.pairingCode"],
    censor: "[redacted]",
  },
  transport: env.isDevelopment ? { target: "pino-pretty", options: { colorize: true } } : undefined,
});
