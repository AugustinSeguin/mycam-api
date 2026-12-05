import { z } from "zod";
import {
  generateDeviceId,
  generateHumanCode,
  generateSecret,
  hmac,
  normalizeHumanCode,
  safeEqual,
} from "../../shared/crypto";
import type { DeviceCredentials } from "./device.protocol";
import { deviceRepository } from "./device.repository";

/** Identité d'une caméra authentifiée. */
export interface DeviceIdentity {
  cameraId: number;
  deviceId: string;
  name: string;
}

export interface ProvisionedDevice {
  cameraId: number;
  deviceId: string;
  deviceSecret: string;
  pairingCode: string;
}

const uuidSchema = z.string().uuid();

/**
 * Cycle de vie des caméras : provisioning (secret propre, seul son HMAC est stocké),
 * authentification, présence, révocation.
 */
export const deviceService = {
  async provision(): Promise<ProvisionedDevice> {
    const deviceId = generateDeviceId();
    const deviceSecret = generateSecret();
    const pairingCode = generateHumanCode();
    const cameraId = await deviceRepository.insertProvisioned({
      deviceId,
      secretHash: hmac(deviceSecret),
      pairingCodeHash: hmac(normalizeHumanCode(pairingCode)),
    });
    return { cameraId, deviceId, deviceSecret, pairingCode };
  },

  async authenticate({ deviceId, secret }: DeviceCredentials): Promise<DeviceIdentity | null> {
    if (!uuidSchema.safeParse(deviceId).success || !secret) return null;
    const device = await deviceRepository.findActiveByDeviceId(deviceId);
    if (!device || !safeEqual(hmac(secret), device.secretHash)) return null;
    return { cameraId: device.cameraId, deviceId: device.deviceId, name: device.name };
  },

  /** false si la caméra a été révoquée : l'appelant doit fermer la connexion. */
  markSeen: (cameraId: number, firmwareVersion?: string): Promise<boolean> =>
    deviceRepository.markSeen(cameraId, firmwareVersion?.slice(0, 32) ?? null),

  revoke: (deviceId: string): Promise<boolean> => deviceRepository.revoke(deviceId),
};
