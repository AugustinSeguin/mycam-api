import { withTransaction } from "../../config/database";
import { hmac, normalizeHumanCode } from "../../shared/crypto";
import { AppError, forbidden } from "../../shared/errors";
import { notificationRepository } from "../notifications/notification.repository";
import { cameraRepository, type CameraRecord } from "./camera.repository";
import { cameraNameSchema, type UpdateCameraInput } from "./camera.schemas";

const invalidPairingCode = () =>
  new AppError(400, "INVALID_PAIRING_CODE", "Code d'appairage invalide ou caméra déjà associée à un compte.");

/** Règles métier côté utilisateur : appairage, partage de propriété, préférences. */
export const cameraService = {
  listForUser: (userId: number): Promise<CameraRecord[]> => cameraRepository.listForUser(userId),

  findForUser: (cameraId: number, userId: number): Promise<CameraRecord | null> =>
    Number.isInteger(cameraId) ? cameraRepository.findForUser(cameraId, userId) : Promise.resolve(null),

  /**
   * Seul le détenteur du code imprimé sur l'étiquette peut revendiquer une caméra,
   * et uniquement si personne ne l'utilise déjà.
   */
  async pair(userId: number, rawCode: string, name: string): Promise<CameraRecord> {
    const cameraId = await withTransaction(async (tx) => {
      const id = await cameraRepository.lockByPairingCodeHash(hmac(normalizeHumanCode(rawCode)), tx);
      if (id === null || (await cameraRepository.hasMembers(id, tx))) throw invalidPairingCode();

      await cameraRepository.rename(id, cameraNameSchema.parse(name), tx);
      await cameraRepository.addMember(userId, id, "owner", tx);
      return id;
    });
    const camera = await cameraRepository.findForUser(cameraId, userId);
    if (!camera) throw new Error(`Caméra ${cameraId} introuvable juste après appairage`);
    return camera;
  },

  /**
   * Retire la caméra du compte. Le propriétaire qui part transmet la propriété au plus ancien
   * membre ; sans membre restant, l'historique est effacé et le code d'appairage redevient utilisable.
   */
  async leave(userId: number, cameraId: number): Promise<void> {
    await withTransaction(async (tx) => {
      const role = await cameraRepository.removeMember(userId, cameraId, tx);
      if (role !== "owner") return;
      const promoted = await cameraRepository.promoteOldestMember(cameraId, tx);
      if (!promoted) await notificationRepository.deleteForCamera(cameraId, tx);
    });
  },

  async update(camera: CameraRecord, userId: number, changes: UpdateCameraInput): Promise<CameraRecord> {
    if (changes.name !== undefined) {
      if (camera.role !== "owner") throw forbidden("Seul le propriétaire peut renommer la caméra.");
      await cameraRepository.rename(camera.id, changes.name);
    }
    if (changes.alertsEnabled !== undefined) {
      await cameraRepository.setAlertsEnabled(userId, camera.id, changes.alertsEnabled);
    }
    return (await cameraRepository.findForUser(camera.id, userId)) ?? camera;
  },
};
