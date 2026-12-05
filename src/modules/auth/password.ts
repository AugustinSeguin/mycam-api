import bcrypt from "bcryptjs";
import { z } from "zod";

const BCRYPT_COST = 12;

/** Longueur plutôt que complexité (recommandations ANSSI / NIST). */
export const passwordPolicy = z
  .string()
  .min(12, "Le mot de passe doit contenir au moins 12 caractères.")
  .max(128, "Le mot de passe est trop long.");

export const hashPassword = (plain: string): Promise<string> => bcrypt.hash(plain, BCRYPT_COST);

/** Hash factice : même durée de vérification, que le compte existe ou non (anti-énumération). */
const TIMING_EQUALIZER_HASH = bcrypt.hashSync("mycam-timing-equalizer", BCRYPT_COST);

/** Compare en temps constant ; accepte un hash absent (compte inexistant) sans le révéler. */
export const verifyPassword = async (plain: string, hash: string | undefined): Promise<boolean> => {
  const matches = await bcrypt.compare(plain, hash ?? TIMING_EQUALIZER_HASH);
  return matches && hash !== undefined;
};
