import type { Response } from "express";
import { AppError } from "../../shared/errors";
import { CameraOfflineError, TooManyViewersError, deviceHub, type FrameSink } from "./device.hub";

const BOUNDARY = "mycamframe";
const MAX_LIVE_DURATION_MS = 15 * 60 * 1000;
/** Au-delà, le spectateur est trop lent : on saute des images plutôt que de saturer la mémoire. */
const MAX_BUFFERED_BYTES = 512 * 1024;

/** Adapte une réponse HTTP en flux `multipart/x-mixed-replace` (MJPEG). */
const createMjpegSink = (res: Response): FrameSink => ({
  push(jpeg) {
    if (res.writableLength > MAX_BUFFERED_BYTES) return;
    res.write(`--${BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`);
    res.write(jpeg);
    res.write("\r\n");
  },
  close() {
    res.end();
  },
});

const toHttpError = (error: unknown): unknown => {
  if (error instanceof CameraOfflineError) return new AppError(503, "CAMERA_OFFLINE", "La caméra est hors ligne.");
  if (error instanceof TooManyViewersError) {
    return new AppError(429, "TOO_MANY_VIEWERS", "Trop de personnes regardent cette caméra.");
  }
  return error;
};

/**
 * Branche la réponse HTTP sur le direct de la caméra jusqu'à fermeture par le client,
 * déconnexion de la caméra ou durée maximale atteinte.
 * @throws AppError si la caméra est hors ligne ou saturée (avant l'envoi des en-têtes).
 */
export const streamLiveVideo = (cameraId: number, res: Response): void => {
  const sink = createMjpegSink(res);
  let detach: () => void;
  try {
    detach = deviceHub.attachViewer(cameraId, sink);
  } catch (error) {
    throw toHttpError(error);
  }

  res.writeHead(200, {
    "Content-Type": `multipart/x-mixed-replace; boundary=${BOUNDARY}`,
    "Cache-Control": "no-store",
    "X-Accel-Buffering": "no",
    Connection: "keep-alive",
  });
  res.flushHeaders();

  const maxDuration = setTimeout(() => res.end(), MAX_LIVE_DURATION_MS);
  res.on("close", () => {
    clearTimeout(maxDuration);
    detach();
  });
};
