import { cameraService } from "../modules/cameras/camera.service";
import { readArgs, requireArg, runScript } from "./cli";

/**
 * Associe une caméra préparée au compte d'un proche, avant de l'offrir : elle apparaîtra
 * directement dans son application, sans code d'appairage à saisir.
 *
 *   npm run device:assign -- --device-id <uuid> --email maman@exemple.fr [--name "Salon"]
 */
runScript(async () => {
  const args = readArgs();
  const camera = await cameraService.assignToUser(
    requireArg(args, "device-id"),
    requireArg(args, "email"),
    args.get("name") ?? "Ma caméra",
  );
  process.stderr.write(`Caméra « ${camera.name} » (n°${camera.id}) associée à ${args.get("email")}.\n`);
});
