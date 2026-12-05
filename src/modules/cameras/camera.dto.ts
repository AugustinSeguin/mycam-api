import type { CameraRecord } from "./camera.repository";

/** Représentation publique d'une caméra (le `deviceId` n'est jamais exposé au front). */
export interface CameraDto {
  id: number;
  name: string;
  role: CameraRecord["role"];
  alertsEnabled: boolean;
  lastSeenAt: Date | null;
  online: boolean;
}

export const toCameraDto = (camera: CameraRecord, online: boolean): CameraDto => ({
  id: camera.id,
  name: camera.name,
  role: camera.role,
  alertsEnabled: camera.alertsEnabled,
  lastSeenAt: camera.lastSeenAt,
  online,
});
