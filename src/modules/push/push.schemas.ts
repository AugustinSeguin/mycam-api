import { z } from "zod";

/**
 * Services de notification des navigateurs autorisés. L'API envoie une requête HTTP vers l'endpoint
 * fourni par le navigateur : sans liste blanche, un utilisateur pourrait lui faire contacter n'importe
 * quelle adresse (même famille de risque que le SSRF corrigé dans l'audit).
 */
const PUSH_SERVICE_HOSTS: ReadonlyArray<RegExp> = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge sous Android, Samsung Internet
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /^(.+\.)?push\.apple\.com$/, // Safari (macOS, iPhone et iPad avec l'application installée)
  /^(.+\.)?notify\.windows\.com$/, // Edge sous Windows
];

export const isAllowedPushEndpoint = (endpoint: string): boolean => {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && PUSH_SERVICE_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
};

const base64Url = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[A-Za-z0-9_-]+=*$/, "Clé invalide");

export const endpointSchema = z
  .string()
  .max(1000)
  .refine(isAllowedPushEndpoint, "Service de notification non reconnu.");

export const subscribeSchema = z.object({
  endpoint: endpointSchema,
  keys: z.object({ p256dh: base64Url(200), auth: base64Url(100) }),
});

export const unsubscribeSchema = z.object({ endpoint: endpointSchema });
