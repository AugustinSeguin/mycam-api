import type { RequestHandler } from "express";
import { cameraService } from "../../modules/cameras/camera.service";
import { notFound } from "../../shared/errors";
import { asyncHandler } from "../asyncHandler";
import { currentUser } from "../requestContext";

/**
 * Charge la caméra `:cameraId` uniquement si l'utilisateur y est lié et l'expose dans `req.camera`.
 * Répond 404 (et non 403) pour ne pas révéler l'existence d'une caméra d'autrui.
 */
export const requireCameraAccess: RequestHandler = asyncHandler(async (req, _res, next) => {
  const camera = await cameraService.findForUser(Number(req.params.cameraId), currentUser(req).id);
  if (!camera) throw notFound("Caméra introuvable.");
  req.camera = camera;
  next();
});
