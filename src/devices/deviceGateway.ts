import type http from "node:http";
import type { Duplex } from "node:stream";
import WebSocket, { WebSocketServer, type RawData } from "ws";
import { z } from "zod";
import { logger } from "../config/logger";
import { emitToUsers } from "../realtime/userSocket";
import { cameraService, type DeviceIdentity } from "../services/cameraService";
import { notificationService } from "../services/notificationService";
import { deviceHub } from "./deviceHub";

/**
 * Point d'entrée WSS des caméras : `wss://<api>/devices/connect`
 * avec l'en-tête `Authorization: Device <deviceId>:<deviceSecret>` (audit C4).
 *
 * Chaque caméra agit uniquement en son nom : son identité vient de son secret,
 * jamais d'un paramètre d'URL ou du corps d'un message (RG-06).
 */
export const DEVICE_PATH = "/devices/connect";
const MAX_FRAME_BYTES = 200 * 1024;
const PING_INTERVAL_MS = 30_000;
const LAST_SEEN_THROTTLE_MS = 60_000;

const messageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hello"), firmware: z.string().max(32).optional() }),
  z.object({ type: z.literal("heartbeat") }),
  z.object({ type: z.literal("motion"), ts: z.number().optional() }),
]);

const isJpeg = (data: Buffer) => data.length > 4 && data[0] === 0xff && data[1] === 0xd8;

const parseAuthorization = (header: string | undefined): { deviceId: string; secret: string } | null => {
  const match = /^Device ([0-9a-fA-F-]{36}):([A-Za-z0-9_-]{20,128})$/.exec(header ?? "");
  return match ? { deviceId: match[1], secret: match[2] } : null;
};

const reject = (socket: Duplex, status: 401 | 404) => {
  socket.write(`HTTP/1.1 ${status} ${status === 401 ? "Unauthorized" : "Not Found"}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
};

const publishStatus = async (cameraId: number, online: boolean) => {
  emitToUsers(await cameraService.members(cameraId), "camera:status", { cameraId, online });
};

export const initDeviceGateway = (server: http.Server): void => {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });
  const alive = new WeakMap<WebSocket, boolean>();

  server.on("upgrade", async (request, socket, head) => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    if (pathname !== DEVICE_PATH) return; // laissé à Socket.IO

    try {
      const credentials = parseAuthorization(request.headers.authorization);
      const identity = credentials && (await cameraService.authenticateDevice(credentials.deviceId, credentials.secret));
      if (!identity) {
        logger.warn({ ip: request.socket.remoteAddress }, "Connexion device refusée");
        return reject(socket, 401);
      }
      wss.handleUpgrade(request, socket, head, (ws) => onDeviceConnected(ws, identity));
    } catch (error) {
      logger.error({ err: error }, "Erreur lors de l'authentification d'un device");
      socket.destroy();
    }
  });

  const onDeviceConnected = (ws: WebSocket, identity: DeviceIdentity) => {
    const { cameraId } = identity;
    let lastSeenWrite = 0;
    const touch = (firmware?: string) => {
      const now = Date.now();
      if (!firmware && now - lastSeenWrite < LAST_SEEN_THROTTLE_MS) return;
      lastSeenWrite = now;
      cameraService
        .markSeen(cameraId, firmware)
        .then((active) => {
          if (!active) ws.close(4001, "revoked"); // révocation effective en moins d'une minute
        })
        .catch((err) => logger.error({ err }, "markSeen"));
    };

    alive.set(ws, true);
    deviceHub.register(identity, ws);
    touch();
    void publishStatus(cameraId, true);
    logger.info({ cameraId }, "Caméra connectée");

    ws.on("pong", () => alive.set(ws, true));

    ws.on("message", (data: RawData, isBinary) => {
      const buffer = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);
      if (isBinary) {
        if (isJpeg(buffer)) deviceHub.broadcastFrame(cameraId, buffer);
        return;
      }
      handleControlMessage(identity, buffer.toString("utf8"), touch);
    });

    ws.on("close", () => {
      deviceHub.unregister(cameraId, ws);
      if (!deviceHub.isOnline(cameraId)) void publishStatus(cameraId, false);
      logger.info({ cameraId }, "Caméra déconnectée");
    });

    ws.on("error", (err) => logger.warn({ err, cameraId }, "Erreur WebSocket device"));
  };

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.get(ws)) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, PING_INTERVAL_MS);
  wss.on("close", () => clearInterval(heartbeat));
};

const handleControlMessage = (identity: DeviceIdentity, raw: string, touch: (firmware?: string) => void) => {
  let message: z.infer<typeof messageSchema>;
  try {
    message = messageSchema.parse(JSON.parse(raw));
  } catch {
    logger.warn({ cameraId: identity.cameraId }, "Message device invalide ignoré");
    return;
  }

  switch (message.type) {
    case "hello":
      touch(message.firmware);
      break;
    case "heartbeat":
      touch();
      break;
    case "motion":
      touch();
      notificationService
        .recordMotion(identity, message.ts)
        .catch((err) => logger.error({ err }, "Enregistrement d'alerte impossible"));
      break;
  }
};
