import type { RequestHandler } from "express";
import { SESSION_COOKIE, resolveSession } from "../../security/session";
import { AppError, asyncHandler } from "../errors";

/** Exige une session valide (cookie HttpOnly). */
export const authenticate: RequestHandler = asyncHandler(async (req, _res, next) => {
  const user = await resolveSession(req.cookies?.[SESSION_COOKIE]);
  if (!user) throw new AppError(401, "UNAUTHENTICATED", "Session expirée, reconnectez-vous.");
  req.user = user;
  next();
});

export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (req.user?.role !== "admin") {
    next(new AppError(403, "FORBIDDEN", "Action réservée à l'administrateur."));
    return;
  }
  next();
};
