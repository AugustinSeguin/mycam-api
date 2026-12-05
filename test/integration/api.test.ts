import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type WebSocket from "ws";
import { pool } from "../../src/config/database";
import { cameraService } from "../../src/modules/cameras/camera.service";
import type { ProvisionedDevice } from "../../src/modules/devices/device.service";
import {
  ApiClient,
  connectDevice,
  createUser,
  provisionDevice,
  readJson,
  type CameraBody,
  type ErrorBody,
  resetDatabase,
  startServer,
  waitFor,
  type TestServer,
} from "../helpers/testServer";

const ALICE = { email: "alice@test.fr", password: "MotDePasseAlice42" };
const BOB = { email: "bob@test.fr", password: "MotDePasseBob4242" };
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(1000, 7), Buffer.from([0xff, 0xd9])]);

let server: TestServer;

beforeAll(async () => {
  await resetDatabase();
  await createUser(ALICE.email, ALICE.password);
  await createUser(BOB.email, BOB.password);
  server = await startServer();
});

afterAll(async () => {
  await server.close();
  await pool.end();
});

const loggedIn = async (user: typeof ALICE) => {
  const client = new ApiClient(server.baseUrl);
  expect((await client.login(user.email, user.password)).status).toBe(200);
  return client;
};

const pair = (client: ApiClient, pairingCode: string, name = "Salon") =>
  client.post("/cameras/pair", { pairingCode, name });

describe("authentification", () => {
  it("refuse un mauvais mot de passe", async () => {
    const response = await new ApiClient(server.baseUrl).login(ALICE.email, "mauvais");
    expect(response.status).toBe(401);
  });

  it("ouvre une session en cookie HttpOnly, sans jeton dans la réponse", async () => {
    const client = new ApiClient(server.baseUrl);
    const response = await client.login(ALICE.email.toUpperCase(), ALICE.password);
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(JSON.stringify(await response.text())).not.toContain("eyJ");
    expect((await client.request("/auth/me")).status).toBe(200);
  });

  it("exige une session pour /auth/me", async () => {
    expect((await new ApiClient(server.baseUrl).request("/auth/me")).status).toBe(401);
  });

  it("révoque les anciennes sessions au changement de mot de passe", async () => {
    await createUser("carol@test.fr", "MotDePasseCarol42");
    const client = await loggedIn({ email: "carol@test.fr", password: "MotDePasseCarol42" });
    const oldCookie = client.cookie;

    const response = await client.request("/auth/password", {
      method: "PUT",
      body: JSON.stringify({ currentPassword: "MotDePasseCarol42", newPassword: "NouveauMotDePasse42" }),
    });
    expect(response.status).toBe(204);
    expect((await client.request("/auth/me")).status).toBe(200);

    const stale = new ApiClient(server.baseUrl);
    stale.cookie = oldCookie;
    expect((await stale.request("/auth/me")).status).toBe(401);
  });

  it("bloque le bruteforce après 10 échecs", async () => {
    const client = new ApiClient(server.baseUrl);
    let status = 0;
    for (let i = 0; i < 11; i++) status = (await client.login("cible@test.fr", `essai${i}`)).status;
    expect(status).toBe(429);
  });
});

describe("caméras", () => {
  let device: ProvisionedDevice;

  beforeEach(async () => {
    device = await provisionDevice();
  });

  it("appaire avec le code de l'étiquette, casse et espaces tolérés", async () => {
    const alice = await loggedIn(ALICE);
    const response = await pair(alice, device.pairingCode.toLowerCase().replace(/-/g, " "));
    expect(response.status).toBe(201);
    expect((await readJson<CameraBody>(response)).camera).toMatchObject({
      name: "Salon",
      role: "owner",
      online: false,
    });
  });

  it("refuse un code invalide ou déjà utilisé", async () => {
    const alice = await loggedIn(ALICE);
    const bob = await loggedIn(BOB);
    expect((await pair(alice, "AAAA-BBBB-CCCC")).status).toBe(400);
    expect((await pair(alice, device.pairingCode)).status).toBe(201);
    expect((await pair(bob, device.pairingCode)).status).toBe(400);
  });

  it("cloisonne les caméras entre comptes (404, pas 403)", async () => {
    const alice = await loggedIn(ALICE);
    const bob = await loggedIn(BOB);
    const { camera } = await readJson<CameraBody>(await pair(alice, device.pairingCode));

    expect((await bob.request(`/cameras/${camera.id}/live`)).status).toBe(404);
    expect((await bob.request(`/cameras/${camera.id}`, { method: "DELETE" })).status).toBe(404);
    expect((await new ApiClient(server.baseUrl).request(`/cameras/${camera.id}/live`)).status).toBe(401);
    expect((await alice.request(`/cameras/abc/live`)).status).toBe(404);
  });

  it("libère le code d'appairage quand plus personne n'utilise la caméra", async () => {
    const alice = await loggedIn(ALICE);
    const bob = await loggedIn(BOB);
    const { camera } = await readJson<CameraBody>(await pair(alice, device.pairingCode));
    expect((await alice.request(`/cameras/${camera.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await pair(bob, device.pairingCode)).status).toBe(201);
  });
});

describe("association par l'administrateur", () => {
  it("place la caméra dans le compte du proche, sans code", async () => {
    const device = await provisionDevice();
    await cameraService.assignToUser(device.deviceId, "BOB@test.fr", "Entrée");
    const bob = await loggedIn(BOB);
    const { cameras } = await readJson<{ cameras: { name: string; role: string }[] }>(await bob.request("/cameras"));
    expect(cameras).toContainEqual(expect.objectContaining({ name: "Entrée", role: "owner" }));
  });

  it("refuse une caméra déjà associée", async () => {
    const device = await provisionDevice();
    await cameraService.assignToUser(device.deviceId, ALICE.email, "Salon");
    await expect(cameraService.assignToUser(device.deviceId, BOB.email, "Pirate")).rejects.toMatchObject({
      code: "ALREADY_PAIRED",
    });
    const bob = await loggedIn(BOB);
    expect((await pair(bob, device.pairingCode)).status).toBe(400);
  });
});

describe("passerelle des caméras et direct", () => {
  let device: ProvisionedDevice;
  let cameraId: number;
  let alice: ApiClient;
  let ws: WebSocket;
  const commands: string[] = [];

  beforeAll(async () => {
    device = await provisionDevice();
    alice = await loggedIn(ALICE);
    cameraId = (await readJson<CameraBody>(await pair(alice, device.pairingCode))).camera.id;
  });

  afterAll(() => ws?.close());

  it("refuse une caméra au secret invalide", async () => {
    const intruder = connectDevice(server.baseUrl, { deviceId: device.deviceId, deviceSecret: "x".repeat(43) });
    const status = await new Promise<number>((resolve) => {
      intruder.on("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
      intruder.on("error", () => undefined);
    });
    expect(status).toBe(401);
  });

  it("répond 503 tant que la caméra est hors ligne", async () => {
    const response = await alice.request(`/cameras/${cameraId}/live`);
    expect(response.status).toBe(503);
    expect((await readJson<ErrorBody>(response)).error.code).toBe("CAMERA_OFFLINE");
  });

  it("relaie les images uniquement pendant qu'un spectateur regarde", async () => {
    ws = connectDevice(server.baseUrl, device);
    ws.on("message", (data, isBinary) => {
      if (!isBinary) commands.push(JSON.parse(data.toString()).type);
    });
    await new Promise((resolve) => ws.on("open", resolve));

    const controller = new AbortController();
    const live = await alice.request(`/cameras/${cameraId}/live`, { signal: controller.signal });
    expect(live.headers.get("content-type")).toMatch(/^multipart\/x-mixed-replace/);
    await waitFor(() => commands.includes("stream:start"));

    ws.send(JPEG, { binary: true });
    const reader = live.body!.getReader();
    let received = 0;
    while (received < JPEG.length) received += (await reader.read()).value?.length ?? 0;
    expect(received).toBeGreaterThanOrEqual(JPEG.length);

    controller.abort();
    await waitFor(() => commands.includes("stream:stop"));
  });

  it("pousse les alertes aux seuls membres de la caméra, avec limitation", async () => {
    const bob = await loggedIn(BOB);
    const aliceSocket = alice.socket();
    const bobSocket = bob.socket();
    const aliceAlerts: unknown[] = [];
    const bobAlerts: unknown[] = [];
    aliceSocket.on("notification", (n) => aliceAlerts.push(n));
    bobSocket.on("notification", (n) => bobAlerts.push(n));
    await waitFor(() => aliceSocket.connected && bobSocket.connected);

    ws.send(JSON.stringify({ type: "motion", ts: Math.floor(Date.now() / 1000) }));
    ws.send(JSON.stringify({ type: "motion" })); // < 5 s : ignorée
    await waitFor(() => aliceAlerts.length === 1);
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(aliceAlerts).toHaveLength(1);
    expect(bobAlerts).toHaveLength(0);
    const history = await readJson<{ notifications: unknown[] }>(
      await alice.request(`/cameras/${cameraId}/notifications`),
    );
    expect(history.notifications).toHaveLength(1);

    aliceSocket.close();
    bobSocket.close();
  });

  it("refuse les sockets sans session", async () => {
    const anonymous = new ApiClient(server.baseUrl).socket();
    const error = await new Promise<string>((resolve) => anonymous.on("connect_error", (e) => resolve(e.message)));
    expect(error).toBe("UNAUTHENTICATED");
  });
});

describe("durcissement HTTP", () => {
  it("rejette les corps trop volumineux", async () => {
    const response = await new ApiClient(server.baseUrl).post("/auth/login", {
      email: "a@b.fr",
      password: "x".repeat(20_000),
    });
    expect(response.status).toBe(400);
  });

  it("ne reflète pas une origine CORS inconnue", async () => {
    const response = await fetch(`${server.baseUrl}/health`, { headers: { Origin: "https://evil.example" } });
    expect(response.headers.get("access-control-allow-origin")).not.toBe("https://evil.example");
  });

  it("réserve l'OTA aux administrateurs", async () => {
    const alice = await loggedIn(ALICE);
    const response = await alice.post("/admin/cameras/1/ota", {
      url: "https://firmware.test/a.bin",
      sha256: "a".repeat(64),
    });
    expect(response.status).toBe(403);
  });
});
