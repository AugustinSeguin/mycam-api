import type http from "node:http";
import type { Duplex } from "node:stream";
import type WebSocket from "ws";
import { WebSocketServer, type RawData } from "ws";
import { logger } from "../../config/logger";
import { cameraRepository } from "../cameras/camera.repository";
import { notificationService } from "../notifications/notification.service";
import { emitToUsers } from "../realtime/userSocket";
import { deviceHub } from "./device.hub";
import {
  DEVICE_PATH,
  MAX_FRAME_BYTES,
  isJpegFrame,
  parseDeviceAuthorization,
  parseDeviceMessage,
  type DeviceMessage,
} from "./device.protocol";
import { deviceService, type DeviceIdentity } from "./device.service";

/**
 * Point d'entrée WebSocket des caméras : `wss://<api>/devices/connect`, en-tête
 * `Authorization: Device <deviceId>:<secret>`. Chaque caméra agit uniquement en son nom :
 * son identité vient de son secret, jamais d'un paramètre d'URL ou d'un message.
 */
const PING_INTERVAL_MS = 30_000;
const PRESENCE_WRITE_INTERVAL_MS = 60_000;

const rejectUpgrade = (socket: Duplex) => {
  socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
  socket.destroy();
};

const publishStatus = async (cameraId: number, online: boolean) => {
  emitToUsers(await cameraRepository.memberIds(cameraId), "camera:status", { cameraId, online });
};

const toBuffer = (data: RawData): Buffer =>
  Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);

/** Gère la vie d'une connexion de caméra authentifiée. */
class DeviceSession {
  private lastPresenceWrite = 0;

  constructor(
    private readonly identity: DeviceIdentity,
    private readonly socket: WebSocket,
  ) {}

  start(): void {
    deviceHub.register(this.identity, this.socket);
    this.recordPresence();
    void publishStatus(this.identity.cameraId, true);
    logger.info({ cameraId: this.identity.cameraId }, "Caméra connectée");

    this.socket.on("message", (data, isBinary) => this.onMessage(toBuffer(data), isBinary));
    this.socket.on("close", () => this.onClose());
    this.socket.on("error", (err) => logger.warn({ err, cameraId: this.identity.cameraId }, "Erreur WebSocket device"));
  }

  private onMessage(data: Buffer, isBinary: boolean): void {
    if (isBinary) {
      if (isJpegFrame(data)) deviceHub.broadcastFrame(this.identity.cameraId, data);
      return;
    }
    const message = parseDeviceMessage(data.toString("utf8"));
    if (message) this.handle(message);
    else logger.warn({ cameraId: this.identity.cameraId }, "Message device invalide ignoré");
  }

  private handle(message: DeviceMessage): void {
    switch (message.type) {
      case "hello":
        this.recordPresence(message.firmware);
        break;
      case "heartbeat":
        this.recordPresence();
        break;
      case "motion":
        this.recordPresence();
        notificationService
          .recordMotion(this.identity, message.ts)
          .catch((err) => logger.error({ err }, "Enregistrement d'alerte impossible"));
        break;
    }
  }

  /** Présence en base au plus une fois par minute ; ferme la connexion si la caméra a été révoquée. */
  private recordPresence(firmware?: string): void {
    const now = Date.now();
    if (!firmware && now - this.lastPresenceWrite < PRESENCE_WRITE_INTERVAL_MS) return;
    this.lastPresenceWrite = now;
    deviceService
      .markSeen(this.identity.cameraId, firmware)
      .then((active) => {
        if (!active) this.socket.close(4001, "revoked");
      })
      .catch((err) => logger.error({ err }, "Mise à jour de présence impossible"));
  }

  private onClose(): void {
    const { cameraId } = this.identity;
    deviceHub.unregister(cameraId, this.socket);
    if (!deviceHub.isOnline(cameraId)) void publishStatus(cameraId, false);
    logger.info({ cameraId }, "Caméra déconnectée");
  }
}

/** Détecte les connexions mortes (caméra débranchée sans fermeture propre). */
const startLivenessProbe = (wss: WebSocketServer) => {
  const alive = new WeakMap<WebSocket, boolean>();
  wss.on("connection", (ws) => {
    alive.set(ws, true);
    ws.on("pong", () => alive.set(ws, true));
  });
  const timer = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.get(ws)) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, PING_INTERVAL_MS);
  wss.on("close", () => clearInterval(timer));
};

export const attachDeviceGateway = (server: http.Server): WebSocketServer => {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });
  startLivenessProbe(wss);

  server.on("upgrade", (request, socket, head) => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    if (pathname !== DEVICE_PATH) return; // laissé à Socket.IO

    const credentials = parseDeviceAuthorization(request.headers.authorization);
    const authentication = credentials ? deviceService.authenticate(credentials) : Promise.resolve(null);

    authentication
      .then((identity) => {
        if (!identity) {
          logger.warn({ ip: request.socket.remoteAddress }, "Connexion device refusée");
          rejectUpgrade(socket);
          return;
        }
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit("connection", ws, request);
          new DeviceSession(identity, ws).start();
        });
      })
      .catch((err) => {
        logger.error({ err }, "Erreur lors de l'authentification d'un device");
        socket.destroy();
      });
  });

  return wss;
};
