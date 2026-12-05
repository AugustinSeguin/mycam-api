import WebSocket from "ws";
import { logger } from "../../config/logger";
import type { DeviceCommand } from "./device.protocol";
import type { DeviceIdentity } from "./device.service";

/** Destinataire d'images (ex. une réponse HTTP MJPEG). Doit écarter lui-même les images s'il est saturé. */
export interface FrameSink {
  push(jpeg: Buffer): void;
  close(): void;
}

export class CameraOfflineError extends Error {}
export class TooManyViewersError extends Error {}

const MAX_VIEWERS_PER_CAMERA = 5;

interface DeviceConnection {
  identity: DeviceIdentity;
  socket: WebSocket;
  viewers: Set<FrameSink>;
}

/**
 * Registre en mémoire des caméras connectées et de leurs spectateurs.
 * La caméra ne diffuse que lorsqu'au moins un spectateur autorisé regarde (stream:start / stream:stop).
 * Une seule instance d'API est supportée (état en mémoire).
 */
export class DeviceHub {
  private readonly connections = new Map<number, DeviceConnection>();

  register(identity: DeviceIdentity, socket: WebSocket): void {
    const previous = this.connections.get(identity.cameraId);
    if (previous) {
      logger.warn({ cameraId: identity.cameraId }, "Nouvelle connexion du device : l'ancienne est fermée");
      previous.socket.close(4000, "replaced");
    }

    const viewers = previous?.viewers ?? new Set<FrameSink>();
    this.connections.set(identity.cameraId, { identity, socket, viewers });
    if (viewers.size > 0) this.send(identity.cameraId, { type: "stream:start" });
  }

  unregister(cameraId: number, socket: WebSocket): void {
    const connection = this.connections.get(cameraId);
    if (connection?.socket !== socket) return; // déjà remplacée par une connexion plus récente
    connection.viewers.forEach((viewer) => viewer.close());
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

  /**
   * Abonne un spectateur au flux de la caméra ; renvoie la fonction de désabonnement.
   * @throws CameraOfflineError | TooManyViewersError
   */
  attachViewer(cameraId: number, sink: FrameSink): () => void {
    const connection = this.connections.get(cameraId);
    if (!connection || !this.isOnline(cameraId)) throw new CameraOfflineError();
    if (connection.viewers.size >= MAX_VIEWERS_PER_CAMERA) throw new TooManyViewersError();

    connection.viewers.add(sink);
    if (connection.viewers.size === 1) this.send(cameraId, { type: "stream:start" });

    return () => {
      const current = this.connections.get(cameraId);
      if (!current?.viewers.delete(sink)) return;
      if (current.viewers.size === 0) this.send(cameraId, { type: "stream:stop" });
    };
  }

  broadcastFrame(cameraId: number, jpeg: Buffer): void {
    this.connections.get(cameraId)?.viewers.forEach((viewer) => viewer.push(jpeg));
  }
}

export const deviceHub = new DeviceHub();
