import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";
import { ZodError, z } from "zod";
import { logger } from "../config/logger";

/**
 * Erreur métier avec un code stable que le front traduit en message lisible
 * (format : `{ error: { code, message } }`).
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export const notFound = (message = "Ressource introuvable.") => new AppError(404, "NOT_FOUND", message);

/** Express 4 ne capture pas les rejets de promesse : on les transmet au gestionnaire d'erreurs. */
export const asyncHandler =
  (handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    handler(req, res, next).catch(next);
  };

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
  if (err?.type === "entity.too.large" || err?.type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "BAD_REQUEST", message: "Requête invalide." } });
    return;
  }

  logger.error({ err, method: req.method, url: req.originalUrl }, "Erreur non gérée");
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Erreur serveur." } });
};
