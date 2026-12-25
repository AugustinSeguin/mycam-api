import webpush from "web-push";
import { defineConfig } from "vitest/config";

// Clés VAPID jetables, générées à chaque exécution (aucune clé dans le dépôt).
const vapid = webpush.generateVAPIDKeys();

/**
 * Variables d'environnement de test. La base pointe par défaut sur le PostgreSQL du
 * docker-compose (base mycam_test) ; surcharger DB_* pour une autre instance.
 */
const testEnv = {
  NODE_ENV: "test",
  HOST: "127.0.0.1",
  DB_HOST: process.env.DB_HOST ?? "localhost",
  DB_PORT: process.env.DB_PORT ?? "5432",
  DB_NAME: process.env.DB_NAME ?? "mycam_test",
  DB_USER: process.env.DB_USER ?? "mycam_app",
  DB_PASSWORD: process.env.DB_PASSWORD ?? "mycam_dev",
  JWT_SECRET: "test-jwt-secret-test-jwt-secret-test-jwt",
  DEVICE_HMAC_KEY: "test-hmac-key-test-hmac-key-test-hmac-key",
  CLIENT_URL: "http://localhost:5173",
  COOKIE_SAMESITE: "lax",
  FIRMWARE_BASE_URL: "https://firmware.test/",
  LOG_LEVEL: "silent",
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
};

export default defineConfig({
  test: {
    env: testEnv,
    include: ["test/**/*.test.ts"],
    // Les tests d'intégration partagent une base : exécution séquentielle des fichiers.
    fileParallelism: false,
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
