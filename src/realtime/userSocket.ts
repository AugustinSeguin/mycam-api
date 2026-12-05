import type http from "node:http";
import { Server, type Socket } from "socket.io";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { resolveSession, sessionTokenFromCookieHeader, type SessionUser } from "../security/session";

/**
 * Canal temps réel vers l'application (audit C3) :
 * - connexion refusée sans session valide (plus de mode « non authentifié ») ;
 * - aucune souscription pilotée par le client : chaque utilisateur est placé
 *   d'office dans sa room `user:<id>` et le serveur décide qui reçoit quoi.
 */
let io: Server | null = null;

const userRoom = (userId: number) => `user:${userId}`;

interface AuthenticatedSocket extends Socket {
  data: { user: SessionUser };
}

export const initUserSocket = (server: http.Server): Server => {
  io = new Server(server, {
    cors: { origin: env.CLIENT_URL, credentials: true },
    transports: ["websocket", "polling"],
    // La passerelle des caméras partage le serveur HTTP : on laisse passer ses upgrades.
    destroyUpgrade: false,
    maxHttpBufferSize: 16 * 1024,
  });

  io.use(async (socket, next) => {
    try {
      const user = await resolveSession(sessionTokenFromCookieHeader(socket.handshake.headers.cookie));
      if (!user) return next(new Error("UNAUTHENTICATED"));
      socket.data.user = user;
      next();
    } catch (error) {
      logger.error({ err: error }, "Erreur d'authentification Socket.IO");
      next(new Error("UNAUTHENTICATED"));
    }
  });

  io.on("connection", (socket: AuthenticatedSocket) => {
    const { user } = socket.data;
    socket.join(userRoom(user.id));
    logger.debug({ userId: user.id }, "Socket utilisateur connectée");
  });

  return io;
};

export const emitToUsers = (userIds: readonly number[], event: string, payload: unknown): void => {
  if (!io || userIds.length === 0) return;
  io.to(userIds.map(userRoom)).emit(event, payload);
};

/** Coupe les sockets d'un utilisateur (déconnexion, changement de mot de passe). */
export const disconnectUser = (userId: number): void => {
  io?.in(userRoom(userId)).disconnectSockets(true);
};
