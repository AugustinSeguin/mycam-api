import { pool } from "../config/database";
import { cameraService } from "../services/cameraService";
import { describeError, readArgs, requireArg } from "./cli";

/**
 * Révoque une caméra perdue, volée ou donnée (audit C4) : son secret n'ouvre plus
 * la passerelle et elle disparaît des comptes. Une connexion déjà ouverte est coupée
 * au heartbeat suivant (moins d'une minute).
 *
 *   npm run device:revoke -- --device-id <uuid>
 */
const main = async () => {
  const deviceId = requireArg(readArgs(), "device-id");
  const revoked = await cameraService.revoke(deviceId);
  process.stderr.write(revoked ? `Caméra ${deviceId} révoquée.\n` : `Aucune caméra active avec cet identifiant.\n`);
};

main()
  .catch((error) => {
    process.stderr.write(`Échec : ${describeError(error)}\n`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
