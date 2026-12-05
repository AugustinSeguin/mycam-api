import { Router } from "express";
import { z } from "zod";
import { CameraOfflineError, LIVE_CONTENT_TYPE, TooManyViewersError, deviceHub } from "../../devices/deviceHub";
import { cameraNameSchema, cameraService, type CameraRecord } from "../../services/cameraService";
import { notificationService } from "../../services/notificationService";
import { AppError, asyncHandler, notFound } from "../errors";
import { authenticate } from "../middleware/authenticate";
import { pairingLimiter } from "../middleware/rateLimiters";
import { requireCameraAccess } from "../middleware/requireCameraAccess";
import { validateBody } from "../middleware/validate";

const MAX_LIVE_DURATION_MS = 15 * 60 * 1000;

const cameraParams = z.object({ cameraId: z.coerce.number().int().positive() });

const pairSchema = z.object({
  pairingCode: z.string().trim().min(8).max(32),
  name: cameraNameSchema,
});

const updateSchema = z
  .object({ name: cameraNameSchema.optional(), alertsEnabled: z.boolean().optional() })
  .refine((body) => body.name !== undefined || body.alertsEnabled !== undefined, "Rien à modifier.");

const historyQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.coerce.date().optional(),
});

const toDto = (camera: CameraRecord) => ({
  id: camera.id,
  name: camera.name,
  role: camera.role,
  alertsEnabled: camera.alertsEnabled,
  lastSeenAt: camera.lastSeenAt,
  online: deviceHub.isOnline(camera.id),
});

export const camerasRouter = Router();
camerasRouter.use(authenticate);
camerasRouter.param("cameraId", (_req, _res, next, value: string) => {
  next(cameraParams.safeParse({ cameraId: value }).success ? undefined : notFound("Caméra introuvable."));
});

camerasRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const cameras = await cameraService.listForUser(req.user!.id);
    res.json({ cameras: cameras.map(toDto) });
  })
);

camerasRouter.post(
  "/pair",
  pairingLimiter,
  validateBody(pairSchema),
  asyncHandler(async (req, res) => {
    const camera = await cameraService.pair(req.user!.id, req.body.pairingCode, req.body.name);
    res.status(201).json({ camera: toDto(camera) });
  })
);

camerasRouter.patch(
  "/:cameraId",
  requireCameraAccess,
  validateBody(updateSchema),
  asyncHandler(async (req, res) => {
    const camera = req.camera!;
    if (req.body.name !== undefined) {
      if (camera.role !== "owner") throw new AppError(403, "FORBIDDEN", "Seul le propriétaire peut renommer la caméra.");
      await cameraService.rename(camera.id, req.body.name);
    }
    if (req.body.alertsEnabled !== undefined) {
      await cameraService.setAlertsEnabled(req.user!.id, camera.id, req.body.alertsEnabled);
    }
    res.json({ camera: toDto((await cameraService.findForUser(camera.id, req.user!.id))!) });
  })
);

camerasRouter.delete(
  "/:cameraId",
  requireCameraAccess,
  asyncHandler(async (req, res) => {
    await cameraService.leave(req.user!.id, req.camera!.id);
    res.status(204).end();
  })
);

camerasRouter.get(
  "/:cameraId/notifications",
  requireCameraAccess,
  asyncHandler(async (req, res) => {
    const { limit, before } = historyQuery.parse(req.query);
    res.json({ notifications: await notificationService.listForCamera(req.camera!.id, limit, before) });
  })
);

/** Direct MJPEG relayé depuis la connexion sortante de la caméra (audit C2, H1, H5). */
camerasRouter.get("/:cameraId/live", requireCameraAccess, (req, res) => {
  let detach: () => void;
  try {
    detach = deviceHub.attachViewer(req.camera!.id, res);
  } catch (error) {
    if (error instanceof CameraOfflineError) {
      throw new AppError(503, "CAMERA_OFFLINE", "La caméra est hors ligne.");
    }
    if (error instanceof TooManyViewersError) {
      throw new AppError(429, "TOO_MANY_VIEWERS", "Trop de personnes regardent cette caméra.");
    }
    throw error;
  }

  res.writeHead(200, {
    "Content-Type": LIVE_CONTENT_TYPE,
    "Cache-Control": "no-store",
    "X-Accel-Buffering": "no",
    Connection: "keep-alive",
  });
  res.flushHeaders(); // le client reçoit les en-têtes avant la première image

  const maxDuration = setTimeout(() => res.end(), MAX_LIVE_DURATION_MS);
  res.on("close", () => {
    clearTimeout(maxDuration);
    detach();
  });
});
