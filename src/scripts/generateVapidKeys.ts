import webpush from "web-push";

/**
 * Génère la paire de clés VAPID des notifications push, à copier dans le .env de l'API.
 * À faire une seule fois : changer de clés désabonne tous les téléphones.
 */
const { publicKey, privateKey } = webpush.generateVAPIDKeys();
process.stdout.write(`VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}\n`);
