import webpush, { WebPushError } from "web-push";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { pushRepository, type NewPushSubscription, type PushSubscriptionRecord } from "./push.repository";

/** Au-delà, les plus anciens abonnements de l'utilisateur sont supprimés (téléphones remplacés…). */
const MAX_SUBSCRIPTIONS_PER_USER = 10;
/** Une alerte de plus d'une heure n'a plus d'intérêt si le téléphone était éteint. */
const ALERT_TTL_SECONDS = 60 * 60;

export interface PushMessage {
  title: string;
  body: string;
  /** Page ouverte au toucher de la notification. */
  url: string;
  /** Une notification par caméra : la suivante remplace la précédente au lieu de s'empiler. */
  tag: string;
}

/** Contact transmis aux services de notification : https: ou mailto: exigé (CLIENT_URL en http en développement). */
const vapidSubject = (): string => {
  if (env.VAPID_SUBJECT) return env.VAPID_SUBJECT;
  return env.CLIENT_URL.startsWith("https://") ? env.CLIENT_URL : "mailto:dev@mycam.invalid";
};

/** Configure le push ; une configuration invalide le désactive sans empêcher l'API de démarrer. */
const configure = (publicKey?: string, privateKey?: string): boolean => {
  if (!publicKey || !privateKey) {
    logger.warn("VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY absents : notifications push désactivées (npm run push:keys)");
    return false;
  }
  try {
    webpush.setVapidDetails(vapidSubject(), publicKey, privateKey);
    return true;
  } catch (err) {
    logger.error({ err }, "Clés VAPID invalides : notifications push désactivées");
    return false;
  }
};

const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = env;
const isConfigured = configure(publicKey, privateKey);

/** Abonnement expiré ou révoqué par l'utilisateur : le service de notification ne le connaît plus. */
const isGone = (error: unknown) =>
  error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410);

const deliver = async (subscription: PushSubscriptionRecord, payload: string, topic: string) => {
  await webpush.sendNotification(
    { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
    payload,
    { TTL: ALERT_TTL_SECONDS, urgency: "high", topic },
  );
};

export const pushService = {
  isEnabled: (): boolean => isConfigured,

  publicKey: (): string | undefined => publicKey,

  async subscribe(userId: number, subscription: NewPushSubscription): Promise<void> {
    await pushRepository.upsert(userId, subscription);
    await pushRepository.trimForUser(userId, MAX_SUBSCRIPTIONS_PER_USER);
  },

  unsubscribe: (userId: number, endpoint: string): Promise<void> => pushRepository.deleteByEndpoint(userId, endpoint),

  /** Téléphone perdu, mot de passe changé : plus aucune notification vers les anciens appareils. */
  forgetUser: (userId: number): Promise<void> => pushRepository.deleteForUser(userId),

  /** Envoie la notification à tous les appareils abonnés ; ne lève jamais (une alerte ne doit pas échouer pour ça). */
  async sendToUsers(userIds: number[], message: PushMessage): Promise<void> {
    if (!isConfigured || userIds.length === 0) return;
    try {
      const subscriptions = await pushRepository.listForUsers(userIds);
      const payload = JSON.stringify(message);
      const topic = message.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
      const results = await Promise.allSettled(subscriptions.map((s) => deliver(s, payload, topic)));

      const delivered: number[] = [];
      const gone: number[] = [];
      results.forEach((result, index) => {
        const { id } = subscriptions[index];
        if (result.status === "fulfilled") delivered.push(id);
        else if (isGone(result.reason)) gone.push(id);
        else logger.warn({ err: result.reason, subscriptionId: id }, "Échec d'envoi d'une notification push");
      });
      await Promise.all([pushRepository.markSuccess(delivered), pushRepository.deleteByIds(gone)]);
      logger.debug({ delivered: delivered.length, removed: gone.length }, "Notifications push envoyées");
    } catch (err) {
      logger.error({ err }, "Envoi des notifications push impossible");
    }
  },
};
