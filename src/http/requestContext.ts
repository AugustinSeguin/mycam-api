import type { Request } from "express";
import type { CameraRecord } from "../modules/cameras/camera.repository";
import type { SessionUser } from "../modules/auth/session";

/**
 * Accès typés au contexte posé par les middlewares, sans assertion non nulle (`!`) dans les routes.
 * Une absence signifie un middleware manquant : c'est une erreur de programmation.
 */
export const currentUser = (req: Request): SessionUser => {
  if (!req.user) throw new Error("authenticate() doit précéder cette route");
  return req.user;
};

export const currentCamera = (req: Request): CameraRecord => {
  if (!req.camera) throw new Error("requireCameraAccess() doit précéder cette route");
  return req.camera;
};
