import { z } from "zod";

/**
 * Contrat entre l'API et le firmware (voir docs/PROTOCOLE_DEVICE.md).
 * Toute évolution doit être répercutée dans iot/CameraWebServer/app_device_client.cpp.
 */
export const DEVICE_PATH = "/devices/connect";
export const MAX_FRAME_BYTES = 200 * 1024;

/** Messages texte envoyés par la caméra. */
export const deviceMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hello"), firmware: z.string().max(32).optional() }),
  z.object({ type: z.literal("heartbeat") }),
  z.object({ type: z.literal("motion"), ts: z.number().optional() }),
]);

export type DeviceMessage = z.infer<typeof deviceMessageSchema>;

/** Commandes envoyées à la caméra. */
export type DeviceCommand =
  { type: "stream:start" } | { type: "stream:stop" } | { type: "ota"; url: string; sha256: string };

export interface DeviceCredentials {
  deviceId: string;
  secret: string;
}

const AUTHORIZATION_PATTERN = /^Device ([0-9a-fA-F-]{36}):([A-Za-z0-9_-]{20,128})$/;

/** `Authorization: Device <deviceId>:<secret>` → identifiants, ou null si le format est invalide. */
export const parseDeviceAuthorization = (header: string | undefined): DeviceCredentials | null => {
  const match = AUTHORIZATION_PATTERN.exec(header ?? "");
  return match ? { deviceId: match[1], secret: match[2] } : null;
};

/** Message texte → message typé, ou null s'il est illisible ou inconnu. */
export const parseDeviceMessage = (raw: string): DeviceMessage | null => {
  try {
    const result = deviceMessageSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
};

/** Une image du direct doit être un JPEG (marqueur SOI FF D8). */
export const isJpegFrame = (data: Buffer): boolean => data.length > 4 && data[0] === 0xff && data[1] === 0xd8;
