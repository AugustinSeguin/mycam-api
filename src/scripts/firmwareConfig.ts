import { readFile } from "node:fs/promises";

/**
 * Génération du `config.h` propre à une caméra (identité, secrets, autorités racines).
 * Les réglages communs à toutes les caméras sont dans `iot/CameraWebServer/settings.h` (versionné).
 */
const ROOT_CA_URLS = ["https://letsencrypt.org/certs/isrgrootx1.pem", "https://letsencrypt.org/certs/isrg-root-x2.pem"];
const PEM_HEADER = "-----BEGIN CERTIFICATE-----";

export interface FirmwareIdentity {
  apiHost: string;
  apiPort: number;
  deviceId: string;
  deviceSecret: string;
  apPassword: string;
  rootCaPem: string;
}

/** Autorités racines Let's Encrypt : depuis un fichier local, sinon téléchargées. */
export const loadRootCertificates = async (caFile?: string): Promise<string> => {
  if (caFile) {
    const pem = (await readFile(caFile, "utf8")).trim();
    if (!pem.includes(PEM_HEADER)) throw new Error(`Aucun certificat dans ${caFile}`);
    return pem;
  }
  const pems = await Promise.all(
    ROOT_CA_URLS.map(async (url) => {
      const response = await fetch(url);
      const pem = (await response.text()).trim();
      if (!response.ok || !pem.startsWith(PEM_HEADER)) throw new Error(`Certificat racine introuvable : ${url}`);
      return pem;
    }),
  );
  return pems.join("\n");
};

const cString = (value: string) => JSON.stringify(value);

export const renderFirmwareConfig = (
  identity: FirmwareIdentity,
): string => `// Généré par mycam-api (npm run device:provision) — NE PAS COMMITER.
// Identité et secrets propres à UNE caméra. Réglages communs : settings.h.
#ifndef CONFIG_H
#define CONFIG_H

#define DEVICE_ID ${cString(identity.deviceId)}
#define DEVICE_SECRET ${cString(identity.deviceSecret)}

#define API_HOST ${cString(identity.apiHost)}
#define API_PORT ${identity.apiPort}

// Mot de passe du Wi-Fi de configuration, imprimé sur l'étiquette
#define AP_PASSWORD ${cString(identity.apPassword)}

// Wi-Fi par défaut (laisser vide : configuré via le portail)
#define WIFI_SSID ""
#define WIFI_PASSWORD ""

// Autorités racines (ISRG Root X1 + X2) : définies une seule fois (app_device_client.cpp)
#ifdef MYCAM_DEFINE_ROOT_CA
extern const char ROOT_CA_PEM[] = R"PEM(
${identity.rootCaPem}
)PEM";
#else
extern const char ROOT_CA_PEM[];
#endif

#endif  // CONFIG_H
`;
