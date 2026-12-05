import { Router } from "express";
import { asyncHandler } from "../../http/asyncHandler";
import { authenticate } from "../../http/middleware/authenticate";
import { pairingLimiter } from "../../http/middleware/rateLimiters";
import { requireCameraAccess } from "../../http/middleware/requireCameraAccess";
import { validateBody } from "../../http/middleware/validate";
import { currentCamera, currentUser } from "../../http/requestContext";
import { notFound } from "../../shared/errors";
import { deviceHub } from "../devices/device.hub";
import { streamLiveVideo } from "../devices/liveStream";
import { notificationService } from "../notifications/notification.service";
import type { CameraRecord } from "./camera.repository";
import {
  cameraIdParamSchema,
  notificationHistoryQuerySchema,
  pairCameraSchema,
  updateCameraSchema,
} from "./camera.schemas";
import { cameraService } from "./camera.service";
import { toCameraDto } from "./camera.dto";

const present = (camera: CameraRecord) => toCameraDto(camera, deviceHub.isOnline(camera.id));

export const camerasRouter = Router();
camerasRouter.use(authenticate);

camerasRouter.param("cameraId", (_req, _res, next, value: string) => {
  next(cameraIdParamSchema.safeParse({ cameraId: value }).success ? undefined : notFound("Caméra introuvable."));
});

camerasRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const cameras = await cameraService.listForUser(currentUser(req).id);
    res.json({ cameras: cameras.map(present) });
  }),
);

camerasRouter.post(
  "/pair",
  pairingLimiter,
  validateBody(pairCameraSchema),
  asyncHandler(async (req, res) => {
    const camera = await cameraService.pair(currentUser(req).id, req.body.pairingCode, req.body.name);
    res.status(201).json({ camera: present(camera) });
  }),
);

camerasRouter.patch(
  "/:cameraId",
  requireCameraAccess,
  validateBody(updateCameraSchema),
  asyncHandler(async (req, res) => {
    const camera = await cameraService.update(currentCamera(req), currentUser(req).id, req.body);
    res.json({ camera: present(camera) });
  }),
);

camerasRouter.delete(
  "/:cameraId",
  requireCameraAccess,
  asyncHandler(async (req, res) => {
    await cameraService.leave(currentUser(req).id, currentCamera(req).id);
    res.status(204).end();
  }),
);

camerasRouter.get(
  "/:cameraId/notifications",
  requireCameraAccess,
  asyncHandler(async (req, res) => {
    const { limit, before } = notificationHistoryQuerySchema.parse(req.query);
    res.json({ notifications: await notificationService.listForCamera(currentCamera(req).id, limit, before) });
  }),
);

/** Direct MJPEG relayé depuis la connexion sortante de la caméra. */
camerasRouter.get("/:cameraId/live", requireCameraAccess, (req, res) => {
  streamLiveVideo(currentCamera(req).id, res);
});
