import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../http/asyncHandler";
import { authenticate } from "../../http/middleware/authenticate";
import { loginLimiter } from "../../http/middleware/rateLimiters";
import { validateBody } from "../../http/middleware/validate";
import { currentUser } from "../../http/requestContext";
import { AppError } from "../../shared/errors";
import { pushService } from "../push/push.service";
import { disconnectUser } from "../realtime/userSocket";
import { closeSession, openSession } from "./session";
import { emailSchema, userService } from "./user.service";

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(1).max(128),
});

export const authRouter = Router();

authRouter.post(
  "/login",
  loginLimiter,
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const result = await userService.verifyCredentials(req.body.email, req.body.password);
    if (!result) throw new AppError(401, "INVALID_CREDENTIALS", "Email ou mot de passe incorrect.");

    openSession(res, result.user.id, result.tokenVersion);
    res.json({ user: result.user });
  }),
);

authRouter.post("/logout", (_req, res) => {
  closeSession(res);
  res.status(204).end();
});

authRouter.get("/me", authenticate, (req, res) => {
  res.json({ user: currentUser(req) });
});

/** Change le mot de passe : révoque les autres sessions et rouvre la session courante. */
authRouter.put(
  "/password",
  authenticate,
  validateBody(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const { id } = currentUser(req);
    const tokenVersion = await userService.changePassword(id, req.body.currentPassword, req.body.newPassword);
    // Plus de notifications vers les anciens appareils ; celui-ci se réabonne de lui-même au rechargement.
    await pushService.forgetUser(id);
    disconnectUser(id);
    openSession(res, id, tokenVersion);
    res.status(204).end();
  }),
);

/** « Se déconnecter de tous les appareils » (téléphone perdu, etc.). */
authRouter.post(
  "/logout-all",
  authenticate,
  asyncHandler(async (req, res) => {
    const { id } = currentUser(req);
    await userService.revokeAllSessions(id);
    await pushService.forgetUser(id);
    disconnectUser(id);
    closeSession(res);
    res.status(204).end();
  }),
);
