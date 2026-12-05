import http from "node:http";
import { createApp } from "./app";
import { attachDeviceGateway } from "./modules/devices/device.gateway";
import { attachUserSocket } from "./modules/realtime/userSocket";

/**
 * Assemble le serveur : API HTTP (Express), temps réel utilisateurs (Socket.IO, /socket.io)
 * et passerelle des caméras (WebSocket, /devices/connect) sur le même port.
 */
export const createServer = (): http.Server => {
  const server = http.createServer(createApp());
  attachUserSocket(server);
  attachDeviceGateway(server);
  return server;
};
