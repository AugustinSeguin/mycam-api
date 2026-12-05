import { deviceService } from "../modules/devices/device.service";
import { readArgs, requireArg, runScript } from "./cli";

/**
 * Révoque une caméra perdue, volée ou donnée : son secret n'ouvre plus la passerelle et elle
 * disparaît des comptes. Une connexion déjà ouverte est coupée au heartbeat suivant (< 1 min).
 *
 *   npm run device:revoke -- --device-id <uuid>
 */
runScript(async () => {
  const deviceId = requireArg(readArgs(), "device-id");
  const revoked = await deviceService.revoke(deviceId);
  process.stderr.write(revoked ? `Caméra ${deviceId} révoquée.\n` : "Aucune caméra active avec cet identifiant.\n");
});
