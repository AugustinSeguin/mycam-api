import pino from "pino";
import { env } from "./env";

/**
 * Logger structuré (audit M5). Les champs sensibles sont masqués même s'ils
 * se retrouvent accidentellement dans un objet journalisé.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "*.password",
      "*.token",
      "*.secret",
      "*.pairingCode",
    ],
    censor: "[redacted]",
  },
  transport: env.isProduction ? undefined : { target: "pino-pretty", options: { colorize: true } },
});
