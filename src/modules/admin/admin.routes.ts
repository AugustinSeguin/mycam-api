import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env";
import { authenticate, requireAdmin } from "../../http/middleware/authenticate";
import { validateBody, validateParams } from "../../http/middleware/validate";
import { AppError } from "../../shared/errors";
import { cameraIdParamSchema } from "../cameras/camera.schemas";
import { deviceHub } from "../devices/device.hub";

/**
 * Mise à jour OTA : l'administrateur pousse une URL de firmware hébergée sur SON serveur
 * (`FIRMWARE_BASE_URL`). La caméra vérifie le certificat TLS et l'empreinte SHA-256.
 */
const otaSchema = z.object({
  url: z.string().url(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
});

export const adminRouter = Router();
adminRouter.use(authenticate, requireAdmin);

adminRouter.post("/cameras/:cameraId/ota", validateParams(cameraIdParamSchema), validateBody(otaSchema), (req, res) => {
  const { url, sha256 } = req.body as z.infer<typeof otaSchema>;
  if (!env.FIRMWARE_BASE_URL || !url.startsWith(env.FIRMWARE_BASE_URL)) {
    throw new AppError(400, "FORBIDDEN_URL", "Le firmware doit être servi depuis FIRMWARE_BASE_URL.");
  }
  const sent = deviceHub.send(Number(req.params.cameraId), { type: "ota", url, sha256: sha256.toLowerCase() });
  if (!sent) throw new AppError(503, "CAMERA_OFFLINE", "La caméra est hors ligne.");
  res.status(202).json({ status: "sent" });
});
