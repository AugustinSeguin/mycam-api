import type { RequestHandler } from "express";
import { cameraService } from "../../services/cameraService";
import { asyncHandler, notFound } from "../errors";

/**
 * Charge la caméra `:cameraId` uniquement si l'utilisateur y est lié (audit C2).
 * Répond 404 (et non 403) pour ne pas révéler l'existence d'une caméra d'autrui.
 */
export const requireCameraAccess: RequestHandler = asyncHandler(async (req, _res, next) => {
  const camera = await cameraService.findForUser(Number(req.params.cameraId), req.user!.id);
  if (!camera) throw notFound("Caméra introuvable.");
  req.camera = camera;
  next();
});
