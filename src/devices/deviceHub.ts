import type { Response } from "express";
import WebSocket from "ws";
import { logger } from "../config/logger";
import type { DeviceIdentity } from "../services/cameraService";

/**
 * Registre des caméras connectées et des spectateurs du direct.
 *
 * La caméra ouvre elle-même une connexion sortante vers l'API (audit H1/H5) :
 * plus d'IP déclarée, plus de connexion du serveur vers le réseau du foyer.
 * Elle ne diffuse que lorsqu'au moins un utilisateur autorisé regarde.
 */
export type DeviceCommand =
  | { type: "stream:start" }
  | { type: "stream:stop" }
  | { type: "ota"; url: string; sha256: string };

const BOUNDARY = "mycamframe";
export const LIVE_CONTENT_TYPE = `multipart/x-mixed-replace; boundary=${BOUNDARY}`;
const MAX_VIEWERS_PER_CAMERA = 5;
/** Au-delà, le spectateur est trop lent : on saute des images plutôt que de saturer la mémoire. */
const MAX_VIEWER_BUFFER_BYTES = 512 * 1024;

interface DeviceConnection {
  identity: DeviceIdentity;
  socket: WebSocket;
  viewers: Set<Response>;
}

export class CameraOfflineError extends Error {}
export class TooManyViewersError extends Error {}

class DeviceHub {
  private readonly connections = new Map<number, DeviceConnection>();

  register(identity: DeviceIdentity, socket: WebSocket): void {
    const previous = this.connections.get(identity.cameraId);
    if (previous) {
      logger.warn({ cameraId: identity.cameraId }, "Nouvelle connexion du device : l'ancienne est fermée");
      previous.socket.close(4000, "replaced");
    }

    const viewers = previous?.viewers ?? new Set<Response>();
    this.connections.set(identity.cameraId, { identity, socket, viewers });
    if (viewers.size > 0) this.send(identity.cameraId, { type: "stream:start" });
  }

  unregister(cameraId: number, socket: WebSocket): void {
    const connection = this.connections.get(cameraId);
    if (!connection || connection.socket !== socket) return; // déjà remplacée
    connection.viewers.forEach((viewer) => viewer.end());
    this.connections.delete(cameraId);
  }

  isOnline(cameraId: number): boolean {
    return this.connections.get(cameraId)?.socket.readyState === WebSocket.OPEN;
  }

  send(cameraId: number, command: DeviceCommand): boolean {
    const connection = this.connections.get(cameraId);
    if (connection?.socket.readyState !== WebSocket.OPEN) return false;
    connection.socket.send(JSON.stringify(command));
    return true;
  }

  /** Branche une réponse HTTP sur le flux d'une caméra ; renvoie la fonction de débranchement. */
  attachViewer(cameraId: number, res: Response): () => void {
    const connection = this.connections.get(cameraId);
    if (!connection || !this.isOnline(cameraId)) throw new CameraOfflineError();
    if (connection.viewers.size >= MAX_VIEWERS_PER_CAMERA) throw new TooManyViewersError();

    connection.viewers.add(res);
    if (connection.viewers.size === 1) this.send(cameraId, { type: "stream:start" });

    return () => {
      const current = this.connections.get(cameraId);
      if (!current?.viewers.delete(res)) return;
      if (current.viewers.size === 0) this.send(cameraId, { type: "stream:stop" });
    };
  }

  broadcastFrame(cameraId: number, jpeg: Buffer): void {
    const connection = this.connections.get(cameraId);
    if (!connection || connection.viewers.size === 0) return;

    const header = Buffer.from(
      `--${BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`
    );
    for (const viewer of connection.viewers) {
      if (viewer.writableLength > MAX_VIEWER_BUFFER_BYTES) continue;
      viewer.write(header);
      viewer.write(jpeg);
      viewer.write("\r\n");
    }
  }
}

export const deviceHub = new DeviceHub();
