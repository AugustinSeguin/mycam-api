import { logger } from "../../config/logger";
import { SlidingWindowLimiter } from "../../shared/slidingWindowLimiter";
import { cameraRepository } from "../cameras/camera.repository";
import { deviceRepository } from "../devices/device.repository";
import type { DeviceIdentity } from "../devices/device.service";
import { emitToUsers } from "../realtime/userSocket";
import { notificationRepository, type NotificationRecord } from "./notification.repository";

const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;
const MOTION_MESSAGE = "Mouvement détecté";

/** Plafond côté serveur : une caméra bavarde ou compromise ne peut ni remplir la base, ni inonder les téléphones. */
const motionLimiter = new SlidingWindowLimiter<number>({
  minIntervalMs: 5_000,
  maxEvents: 30,
  windowMs: 60 * 60 * 1000,
});

/** Horodatage de la caméra accepté s'il est plausible, sinon heure du serveur. */
export const resolveEventDate = (deviceUnixSeconds: unknown, now = Date.now()): Date => {
  if (typeof deviceUnixSeconds === "number" && Number.isFinite(deviceUnixSeconds)) {
    const ms = deviceUnixSeconds * 1000;
    if (Math.abs(ms - now) < MAX_CLOCK_SKEW_MS) return new Date(ms);
  }
  return new Date(now);
};

export const notificationService = {
  async recordMotion(device: DeviceIdentity, deviceTimestamp: unknown): Promise<void> {
    if (!motionLimiter.tryAcquire(device.cameraId)) {
      logger.debug({ cameraId: device.cameraId }, "Alerte ignorée (limite de fréquence)");
      return;
    }

    const notification = await notificationRepository.insert({
      cameraId: device.cameraId,
      type: "motion",
      message: MOTION_MESSAGE,
      createdAt: resolveEventDate(deviceTimestamp),
    });
    const [recipients, cameraName] = await Promise.all([
      cameraRepository.memberIds(device.cameraId, { alertsOnly: true }),
      deviceRepository.findName(device.cameraId),
    ]);

    emitToUsers(recipients, "notification", {
      ...notification,
      cameraId: device.cameraId,
      cameraName: cameraName ?? device.name,
    });
  },

  listForCamera: (cameraId: number, limit: number, before?: Date): Promise<NotificationRecord[]> =>
    notificationRepository.listForCamera(cameraId, limit, before),
};
