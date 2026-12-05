import { readFile } from "node:fs/promises";
import { pool } from "../config/database";
import { cameraService } from "../services/cameraService";
import { generateHumanCode } from "../security/crypto";
import { describeError, readArgs, requireArg } from "./cli";

/**
 * Provisionne une caméra (audit C4, H2, H6, L3) : identité + secret propres au device,
 * code d'appairage et mot de passe d'AP uniques, CA TLS épinglée.
 *
 *   npm run -s device:provision -- --api-url https://api.mycam.cleanascode.fr > config.h
 *   (option --ca-file /etc/ssl/certs/ISRG_Root_X1.pem pour ne pas télécharger les racines)
 *
 * - stdout : le fichier config.h à placer dans iot/CameraWebServer/ (ne jamais le commiter)
 * - stderr : les informations à imprimer sur l'étiquette de la caméra
 */
const ROOT_CA_URLS = ["https://letsencrypt.org/certs/isrgrootx1.pem", "https://letsencrypt.org/certs/isrg-root-x2.pem"];

const loadRootCertificates = async (caFile?: string): Promise<string> => {
  if (caFile) {
    const pem = (await readFile(caFile, "utf8")).trim();
    if (!pem.includes("-----BEGIN CERTIFICATE-----")) throw new Error(`Aucun certificat dans ${caFile}`);
    return pem;
  }
  const pems = await Promise.all(
    ROOT_CA_URLS.map(async (url) => {
      const response = await fetch(url);
      const pem = (await response.text()).trim();
      if (!response.ok || !pem.startsWith("-----BEGIN CERTIFICATE-----")) {
        throw new Error(`Certificat racine introuvable : ${url}`);
      }
      return pem;
    })
  );
  return pems.join("\n");
};

const cString = (value: string) => JSON.stringify(value);

const renderConfigHeader = (params: {
  apiHost: string;
  apiPort: number;
  deviceId: string;
  deviceSecret: string;
  apPassword: string;
  rootCa: string;
}) => `// Généré par mycam-api/src/scripts/provisionDevice.ts — NE PAS COMMITER.
// Contient le secret propre à cette caméra.
#ifndef CONFIG_H
#define CONFIG_H

#define FIRMWARE_VERSION "2.0.0"

// Identité du device (audit C4)
#define DEVICE_ID ${cString(params.deviceId)}
#define DEVICE_SECRET ${cString(params.deviceSecret)}

// API (connexion WSS sortante)
#define API_HOST ${cString(params.apiHost)}
#define API_PORT ${params.apiPort}
#define API_DEVICE_PATH "/devices/connect"

// Wi-Fi par défaut (laisser vide : configuré via le portail)
#define WIFI_SSID ""
#define WIFI_PASSWORD ""

// Portail de configuration : mot de passe propre à cette caméra (audit H6, L3)
#define AP_PASSWORD ${cString(params.apPassword)}
#define AP_TIMEOUT_MS (10UL * 60UL * 1000UL)

// Photos sur la carte SD
#define SAVE_INTERVAL 5
#define ENCRYPT_SD_PHOTOS 0   // 1 = photos chiffrées (AES-256-GCM), lisibles avec tools/decrypt_photos.py

// Serveur HTTP local de debug (audit H5) : 0 en production
#define ENABLE_LOCAL_HTTP 0

#define DEBUG_MODE 0          // 0 en production (audit M5)

// Autorités racines Let's Encrypt (ISRG Root X1 + X2) pour vérifier le TLS (audit H4).
// Définies une seule fois (dans app_device_client.cpp), déclarées partout ailleurs.
#ifdef MYCAM_DEFINE_ROOT_CA
extern const char ROOT_CA_PEM[] = R"PEM(
${params.rootCa}
)PEM";
#else
extern const char ROOT_CA_PEM[];
#endif

#endif // CONFIG_H
`;

const main = async (): Promise<void> => {
  const args = readArgs();
  const apiUrl = new URL(requireArg(args, "api-url"));
  if (apiUrl.protocol !== "https:") throw new Error("--api-url doit être en https");

  const rootCa = await loadRootCertificates(args["ca-file"]);
  const device = await cameraService.provision();
  const apPassword = generateHumanCode(12, 4).replace(/-/g, "");

  process.stdout.write(
    renderConfigHeader({
      apiHost: apiUrl.hostname,
      apiPort: Number(apiUrl.port || 443),
      deviceId: device.deviceId,
      deviceSecret: device.deviceSecret,
      apPassword,
      rootCa,
    })
  );

  process.stderr.write(
    [
      "",
      "=== Étiquette de la caméra ===",
      `Caméra n°                     : ${device.cameraId}`,
      `Wi-Fi de configuration        : ESP32-CAM-XXXXXX (6 derniers caractères de l'adresse MAC)`,
      `Mot de passe Wi-Fi config.    : ${apPassword}`,
      `Code d'appairage              : ${device.pairingCode}`,
      "",
      "Ces informations ne sont affichées qu'une fois : seul leur HMAC est stocké en base.",
      "",
    ].join("\n")
  );
};

main()
  .catch((error) => {
    process.stderr.write(`Échec : ${describeError(error)}\n`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
