import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env";
import { deviceHub } from "../../devices/deviceHub";
import { AppError } from "../errors";
import { authenticate, requireAdmin } from "../middleware/authenticate";
import { validateBody, validateParams } from "../middleware/validate";

/**
 * Mise à jour OTA (audit M4) : l'administrateur pousse une URL de firmware
 * hébergée sur SON serveur. La caméra vérifie le certificat TLS, l'empreinte SHA-256,
 * et (si Secure Boot est activé) la signature de l'image.
 */
const otaSchema = z.object({
  url: z.string().url(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
});

export const adminRouter = Router();
adminRouter.use(authenticate, requireAdmin);

adminRouter.post(
  "/cameras/:cameraId/ota",
  validateParams(z.object({ cameraId: z.coerce.number().int().positive() })),
  validateBody(otaSchema),
  (req, res) => {
    if (!env.FIRMWARE_BASE_URL || !req.body.url.startsWith(env.FIRMWARE_BASE_URL)) {
      throw new AppError(400, "FORBIDDEN_URL", "Le firmware doit être servi depuis FIRMWARE_BASE_URL.");
    }
    const sent = deviceHub.send(Number(req.params.cameraId), {
      type: "ota",
      url: req.body.url,
      sha256: req.body.sha256.toLowerCase(),
    });
    if (!sent) throw new AppError(503, "CAMERA_OFFLINE", "La caméra est hors ligne.");
    res.status(202).json({ status: "sent" });
  }
);
