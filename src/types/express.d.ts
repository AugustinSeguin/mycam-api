import type { SessionUser } from "../security/session";
import type { CameraRecord } from "../services/cameraService";

declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
      camera?: CameraRecord;
    }
  }
}

export {};
