import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type * as WebPush from "web-push";
import type WebSocket from "ws";

// Les services de notification (Google, Apple…) sont simulés : on vérifie ce que l'API leur envoie.
const sent = vi.hoisted(() => ({
  calls: [] as Array<{ endpoint: string; payload: string }>,
  goneEndpoints: new Set<string>(),
}));
vi.mock("web-push", async (importOriginal) => {
  const actual = await importOriginal<typeof WebPush>();
  const sendNotification = async (subscription: { endpoint: string }, payload: string) => {
    if (sent.goneEndpoints.has(subscription.endpoint)) {
      throw new actual.WebPushError("Gone", 410, {}, "", subscription.endpoint);
    }
    sent.calls.push({ endpoint: subscription.endpoint, payload });
    return { statusCode: 201, body: "", headers: {} };
  };
  const library = (actual as unknown as { default: typeof actual }).default;
  return { ...actual, default: { ...library, sendNotification }, sendNotification };
});

import { pool } from "../../src/config/database";
import {
  ApiClient,
  connectDevice,
  createUser,
  provisionDevice,
  readJson,
  resetDatabase,
  startServer,
  waitFor,
  type ErrorBody,
  type TestServer,
} from "../helpers/testServer";

const ALICE = { email: "alice@push.fr", password: "MotDePasseAlice42" };
const BOB = { email: "bob@push.fr", password: "MotDePasseBob4242" };
const subscription = (id: string) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
  keys: {
    // Clé publique P-256 et secret d'authentification valides (format attendu par le chiffrement Web Push).
    p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
    auth: "tBHItJI5svbpez7KI4CCXg",
  },
});

let server: TestServer;
let alice: ApiClient;
let bob: ApiClient;

const loggedIn = async (user: typeof ALICE) => {
  const client = new ApiClient(server.baseUrl);
  expect((await client.login(user.email, user.password)).status).toBe(200);
  return client;
};

const subscribe = (client: ApiClient, id: string) => client.post("/push/subscriptions", subscription(id));

beforeAll(async () => {
  await resetDatabase();
  await createUser(ALICE.email, ALICE.password);
  await createUser(BOB.email, BOB.password);
  server = await startServer();
  alice = await loggedIn(ALICE);
  bob = await loggedIn(BOB);
});

afterAll(async () => {
  await server.close();
  await pool.end();
});

beforeEach(() => {
  sent.calls.length = 0;
  sent.goneEndpoints.clear();
});

describe("abonnements push", () => {
  it("donne la clé publique VAPID aux utilisateurs connectés seulement", async () => {
    const response = await alice.request("/push/public-key");
    expect(response.status).toBe(200);
    expect((await readJson<{ publicKey: string }>(response)).publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    expect((await new ApiClient(server.baseUrl).request("/push/public-key")).status).toBe(401);
  });

  it("enregistre un abonnement et refuse un service de notification inconnu", async () => {
    expect((await subscribe(alice, "alice-phone")).status).toBe(201);
    expect((await subscribe(alice, "alice-phone")).status).toBe(201); // idempotent

    const ssrf = await alice.post("/push/subscriptions", { ...subscription("x"), endpoint: "https://127.0.0.1/admin" });
    expect(ssrf.status).toBe(400);
    expect((await readJson<ErrorBody>(ssrf)).error.code).toBe("VALIDATION_ERROR");
  });
});

describe("envoi des alertes", () => {
  let ws: WebSocket;
  let cameraId: number;

  beforeAll(async () => {
    const device = await provisionDevice();
    const paired = await alice.post("/cameras/pair", { pairingCode: device.pairingCode, name: "Entrée" });
    cameraId = (await readJson<{ camera: { id: number } }>(paired)).camera.id;
    ws = connectDevice(server.baseUrl, device);
    await new Promise((resolve) => ws.once("open", resolve));
  });

  afterAll(async () => {
    // Laisse le serveur traiter la déconnexion de la caméra avant la fermeture de la base.
    await new Promise((resolve) => {
      ws.once("close", resolve);
      ws.close();
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
  });

  it("notifie les téléphones des membres de la caméra, et seulement eux", async () => {
    await subscribe(bob, "bob-phone");
    ws.send(JSON.stringify({ type: "motion" }));
    await waitFor(() => sent.calls.length === 1);
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(sent.calls).toHaveLength(1);
    expect(sent.calls[0].endpoint).toContain("alice-phone");
    expect(JSON.parse(sent.calls[0].payload)).toEqual({
      title: "Entrée : mouvement détecté",
      body: "Touchez pour voir le direct.",
      url: `/cameras/${cameraId}`,
      tag: `camera-${cameraId}`,
    });
  });

  it("supprime un abonnement que le service de notification ne connaît plus", async () => {
    await subscribe(alice, "alice-old-phone");
    sent.goneEndpoints.add(subscription("alice-old-phone").endpoint);
    await new Promise((resolve) => setTimeout(resolve, 5_100)); // limite : une alerte toutes les 5 s
    ws.send(JSON.stringify({ type: "motion" }));
    await waitFor(() => sent.calls.length === 1);
    await new Promise((resolve) => setTimeout(resolve, 200));

    const { rows } = await pool.query<{ endpoint: string }>("SELECT endpoint FROM push_subscriptions");
    expect(rows.map((r) => r.endpoint)).not.toContain(subscription("alice-old-phone").endpoint);
  });

  it("n'envoie plus rien après désabonnement ou « déconnecter tous les appareils »", async () => {
    const unsubscribed = await alice.request("/push/subscriptions", {
      method: "DELETE",
      body: JSON.stringify({ endpoint: subscription("alice-phone").endpoint }),
    });
    expect(unsubscribed.status).toBe(204);

    await subscribe(bob, "bob-tablet");
    expect((await bob.post("/auth/logout-all")).status).toBe(204);
    const { rows } = await pool.query("SELECT 1 FROM push_subscriptions");
    expect(rows).toHaveLength(0);
  });
});
