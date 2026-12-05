import type { CameraRecord } from "../modules/cameras/camera.repository";
import type { SessionUser } from "../modules/auth/session";

declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
      camera?: CameraRecord;
    }
  }
}

export {};
