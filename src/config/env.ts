import "dotenv/config";
import { z } from "zod";

/**
 * Configuration validée au démarrage : l'API refuse de démarrer si un secret
 * manque ou est trop faible (audit C1, M2, M7). Aucune valeur de repli codée en dur.
 */
const secret = (name: string) =>
  z
    .string({ error: `${name} est obligatoire` })
    .min(32, `${name} doit faire au moins 32 caractères (openssl rand -base64 48)`);

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    HOST: z.string().default("127.0.0.1"),
    PORT: z.coerce.number().int().positive().default(3000),

    DB_HOST: z.string().min(1),
    DB_PORT: z.coerce.number().int().positive().default(5432),
    DB_NAME: z.string().min(1),
    DB_USER: z.string().min(1),
    DB_PASSWORD: z.string().min(1),

    JWT_SECRET: secret("JWT_SECRET"),
    DEVICE_HMAC_KEY: secret("DEVICE_HMAC_KEY"),

    CLIENT_URL: z.string().url(),
    COOKIE_SAMESITE: z.enum(["strict", "lax", "none"]).default("strict"),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),

    FIRMWARE_BASE_URL: z.string().url().optional(),

    // Notifications push (npm run push:keys). Absentes : l'API fonctionne, sans notifications.
    VAPID_PUBLIC_KEY: z.string().min(40).optional(),
    VAPID_PRIVATE_KEY: z.string().min(20).optional(),
    VAPID_SUBJECT: z
      .string()
      .regex(/^(https:\/\/|mailto:).+/, "VAPID_SUBJECT doit commencer par https:// ou mailto:")
      .optional(),
    LOG_LEVEL: z.enum(["silent", "fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV === "production" && !value.CLIENT_URL.startsWith("https://")) {
      ctx.addIssue({ code: "custom", path: ["CLIENT_URL"], message: "CLIENT_URL doit être en https en production" });
    }
    if (Boolean(value.VAPID_PUBLIC_KEY) !== Boolean(value.VAPID_PRIVATE_KEY)) {
      ctx.addIssue({
        code: "custom",
        path: ["VAPID_PRIVATE_KEY"],
        message: "VAPID_PUBLIC_KEY et VAPID_PRIVATE_KEY vont ensemble",
      });
    }
  });

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`).join("\n");
  // eslint-disable-next-line no-console
  console.error(`Configuration invalide :\n${details}`);
  process.exit(1);
}

export const env = Object.freeze({
  ...parsed.data,
  isProduction: parsed.data.NODE_ENV === "production",
  isDevelopment: parsed.data.NODE_ENV === "development",
});

export type Env = typeof env;
