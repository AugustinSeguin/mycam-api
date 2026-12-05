import { Router } from "express";
import { z } from "zod";
import { disconnectUser } from "../../realtime/userSocket";
import { closeSession, openSession } from "../../security/session";
import { emailSchema, userService } from "../../services/userService";
import { AppError, asyncHandler } from "../errors";
import { authenticate } from "../middleware/authenticate";
import { loginLimiter } from "../middleware/rateLimiters";
import { validateBody } from "../middleware/validate";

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
  })
);

authRouter.post("/logout", (_req, res) => {
  closeSession(res);
  res.status(204).end();
});

authRouter.get("/me", authenticate, (req, res) => {
  res.json({ user: req.user });
});

/** Changement de mot de passe : révoque toutes les autres sessions et rouvre la session courante. */
authRouter.put(
  "/password",
  authenticate,
  validateBody(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;
    const tokenVersion = await userService.changePassword(userId, req.body.currentPassword, req.body.newPassword);
    disconnectUser(userId);
    openSession(res, userId, tokenVersion);
    res.status(204).end();
  })
);

/** « Se déconnecter de tous les appareils » (téléphone perdu, etc.). */
authRouter.post(
  "/logout-all",
  authenticate,
  asyncHandler(async (req, res) => {
    await userService.revokeAllSessions(req.user!.id);
    disconnectUser(req.user!.id);
    closeSession(res);
    res.status(204).end();
  })
);
