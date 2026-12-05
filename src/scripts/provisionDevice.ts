import { deviceService } from "../modules/devices/device.service";
import { generateHumanCode } from "../shared/crypto";
import { UsageError, readArgs, requireArg, runScript } from "./cli";

/**
 * Provisionne une caméra : identité + secret propres, code d'appairage et mot de passe d'AP uniques.
 *
 *   npm run -s device:provision -- --api-url https://api.mycam.cleanascode.fr > camera-3.json
 *
 * stdout : identité JSON, à passer à iot/tools/prepare_camera.py (qui l'écrit dans la caméra).
 *          Contient le secret de la caméra : à supprimer une fois la caméra préparée.
 * stderr : résumé. Le secret et les codes ne sont affichés qu'une fois : seuls des HMAC sont stockés.
 */
export interface ProvisionedIdentity {
  cameraId: number;
  deviceId: string;
  deviceSecret: string;
  pairingCode: string;
  apPassword: string;
  apiHost: string;
  apiPort: number;
}

runScript(async () => {
  const apiUrl = new URL(requireArg(readArgs(), "api-url"));
  if (apiUrl.protocol !== "https:") throw new UsageError("--api-url doit être en https");

  const device = await deviceService.provision();
  const identity: ProvisionedIdentity = {
    ...device,
    apPassword: generateHumanCode(12).replace(/-/g, ""),
    apiHost: apiUrl.hostname,
    apiPort: Number(apiUrl.port || 443),
  };

  process.stdout.write(`${JSON.stringify(identity, null, 2)}\n`);
  process.stderr.write(
    `Caméra n°${identity.cameraId} créée (device ${identity.deviceId}).\n` +
      "Étape suivante : python3 tools/prepare_camera.py --identity <ce fichier> (dépôt du firmware).\n",
  );
});
