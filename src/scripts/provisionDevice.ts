import { deviceService } from "../modules/devices/device.service";
import { generateHumanCode } from "../shared/crypto";
import { UsageError, readArgs, requireArg, runScript } from "./cli";
import { loadRootCertificates, renderFirmwareConfig } from "./firmwareConfig";

/**
 * Provisionne une caméra : identité + secret propres, code d'appairage et mot de passe d'AP uniques.
 *
 *   npm run -s device:provision -- --api-url https://api.mycam.cleanascode.fr > config.h
 *   (option --ca-file <pem> pour ne pas télécharger les autorités racines)
 *
 * stdout : config.h à copier dans iot/CameraWebServer/ (jamais commité)
 * stderr : informations de l'étiquette (affichées une seule fois : seuls des HMAC sont stockés)
 */
runScript(async () => {
  const args = readArgs();
  const apiUrl = new URL(requireArg(args, "api-url"));
  if (apiUrl.protocol !== "https:") throw new UsageError("--api-url doit être en https");

  const rootCaPem = await loadRootCertificates(args.get("ca-file"));
  const device = await deviceService.provision();
  const apPassword = generateHumanCode(12).replace(/-/g, "");

  process.stdout.write(
    renderFirmwareConfig({
      apiHost: apiUrl.hostname,
      apiPort: Number(apiUrl.port || 443),
      deviceId: device.deviceId,
      deviceSecret: device.deviceSecret,
      apPassword,
      rootCaPem,
    }),
  );

  process.stderr.write(
    [
      "",
      "=== Étiquette de la caméra ===",
      `Caméra n°                  : ${device.cameraId}`,
      `Device ID                  : ${device.deviceId}`,
      "Wi-Fi de configuration     : ESP32-CAM-XXXXXX (fin de l'adresse MAC)",
      `Mot de passe Wi-Fi config. : ${apPassword}`,
      `Code d'appairage           : ${device.pairingCode}`,
      "",
    ].join("\n"),
  );
});
