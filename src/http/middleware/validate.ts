import type { RequestHandler } from "express";
import type { ZodTypeAny } from "zod";

/** Valide et normalise `req.body` / `req.params` (audit M6). Les erreurs partent dans `errorHandler`. */
export const validateBody =
  (schema: ZodTypeAny): RequestHandler =>
  (req, _res, next) => {
    req.body = schema.parse(req.body);
    next();
  };

export const validateParams =
  (schema: ZodTypeAny): RequestHandler =>
  (req, _res, next) => {
    schema.parse(req.params); // Express réaffecte req.params à chaque couche : on valide sans remplacer
    next();
  };
