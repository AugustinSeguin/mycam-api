import type { ErrorRequestHandler } from "express";
import { ZodError, z } from "zod";
import { logger } from "../config/logger";
import { AppError } from "../shared/errors";

const isBodyParserError = (err: unknown): boolean =>
  typeof err === "object" &&
  err !== null &&
  "type" in err &&
  (err.type === "entity.too.large" || err.type === "entity.parse.failed");

/** Traduit toute erreur en réponse JSON `{ error: { code, message } }`. Dernier middleware de l'app. */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: { code: "VALIDATION_ERROR", message: "Données invalides.", details: z.flattenError(err).fieldErrors },
    });
    return;
  }
  if (isBodyParserError(err)) {
    res.status(400).json({ error: { code: "BAD_REQUEST", message: "Requête invalide." } });
    return;
  }

  logger.error({ err, method: req.method, url: req.originalUrl }, "Erreur non gérée");
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Erreur serveur." } });
};
