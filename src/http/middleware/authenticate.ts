import type { RequestHandler } from "express";
import { SESSION_COOKIE, resolveSession } from "../../modules/auth/session";
import { forbidden, unauthenticated } from "../../shared/errors";
import { asyncHandler } from "../asyncHandler";

/** Exige une session valide (cookie HttpOnly) et expose l'utilisateur dans `req.user`. */
export const authenticate: RequestHandler = asyncHandler(async (req, _res, next) => {
  const user = await resolveSession(req.cookies?.[SESSION_COOKIE]);
  if (!user) throw unauthenticated();
  req.user = user;
  next();
});

export const requireAdmin: RequestHandler = (req, _res, next) => {
  next(req.user?.role === "admin" ? undefined : forbidden("Action réservée à l'administrateur."));
};
