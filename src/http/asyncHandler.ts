import type { NextFunction, Request, RequestHandler, Response } from "express";

/** Express 4 ne capture pas les rejets de promesse : on les transmet au gestionnaire d'erreurs. */
export const asyncHandler =
  (handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    handler(req, res, next).catch(next);
  };
