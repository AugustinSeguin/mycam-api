import { Router } from "express";
import { asyncHandler } from "../../http/asyncHandler";
import { authenticate } from "../../http/middleware/authenticate";
import { validateBody } from "../../http/middleware/validate";
import { currentUser } from "../../http/requestContext";
import { AppError } from "../../shared/errors";
import { subscribeSchema, unsubscribeSchema } from "./push.schemas";
import { pushService } from "./push.service";

const pushDisabled = () =>
  new AppError(503, "PUSH_DISABLED", "Les notifications ne sont pas encore disponibles sur ce serveur.");

export const pushRouter = Router();
pushRouter.use(authenticate);

/** Clé publique VAPID dont le navigateur a besoin pour s'abonner. */
pushRouter.get("/public-key", (_req, res) => {
  const publicKey = pushService.publicKey();
  if (!pushService.isEnabled() || !publicKey) throw pushDisabled();
  res.json({ publicKey });
});

pushRouter.post(
  "/subscriptions",
  validateBody(subscribeSchema),
  asyncHandler(async (req, res) => {
    if (!pushService.isEnabled()) throw pushDisabled();
    const { endpoint, keys } = req.body;
    await pushService.subscribe(currentUser(req).id, { endpoint, p256dh: keys.p256dh, auth: keys.auth });
    res.status(201).end();
  }),
);

pushRouter.delete(
  "/subscriptions",
  validateBody(unsubscribeSchema),
  asyncHandler(async (req, res) => {
    await pushService.unsubscribe(currentUser(req).id, req.body.endpoint);
    res.status(204).end();
  }),
);
