import type { AddressInfo } from "node:net";
import type http from "node:http";
import { io, type Socket } from "socket.io-client";
import WebSocket from "ws";
import { pool } from "../../src/config/database";
import { runMigrations } from "../../src/db/migrator";
import { userService } from "../../src/modules/auth/user.service";
import { deviceService, type ProvisionedDevice } from "../../src/modules/devices/device.service";
import { createServer } from "../../src/server";

export const CLIENT_ORIGIN = "http://localhost:5173";

/** `Response.json()` typé pour les assertions. */
export const readJson = <T>(response: Response): Promise<T> => response.json() as Promise<T>;

export interface CameraBody {
  camera: { id: number; name: string; role: string; online: boolean };
}
export interface ErrorBody {
  error: { code: string; message: string };
}

/** Repart d'un schéma vide puis applique toutes les migrations. */
export const resetDatabase = async (): Promise<void> => {
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await runMigrations(pool);
};

export interface TestServer {
  baseUrl: string;
  close: () => Promise<void>;
}

export const startServer = async (): Promise<TestServer> => {
  const server: http.Server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
};

export const createUser = (email: string, password: string) =>
  userService.create({ email, password, firstname: "Test", lastname: "User", role: "user" });

export const provisionDevice = (): Promise<ProvisionedDevice> => deviceService.provision();

/** Client HTTP minimal qui conserve le cookie de session, comme un navigateur. */
export class ApiClient {
  cookie?: string;

  constructor(private readonly baseUrl: string) {}

  async request(path: string, init: RequestInit = {}): Promise<Response> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Origin: CLIENT_ORIGIN,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...init.headers,
      },
    });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) this.cookie = setCookie.split(";")[0];
    return response;
  }

  post = (path: string, body?: unknown) =>
    this.request(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

  login = (email: string, password: string) => this.post("/auth/login", { email, password });

  socket(): Socket {
    return io(this.baseUrl, {
      transports: ["websocket"],
      reconnection: false,
      extraHeaders: this.cookie ? { Cookie: this.cookie } : {},
    });
  }
}

export const connectDevice = (baseUrl: string, device: Pick<ProvisionedDevice, "deviceId" | "deviceSecret">) =>
  new WebSocket(`${baseUrl.replace("http", "ws")}/devices/connect`, {
    headers: { Authorization: `Device ${device.deviceId}:${device.deviceSecret}` },
  });

export const waitFor = async (condition: () => boolean, timeoutMs = 2000): Promise<void> => {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error("Condition non atteinte à temps");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};
