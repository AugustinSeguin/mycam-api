import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { env } from "../config/env";

/** Alphabet Crockford sans caractères ambigus (0/O, 1/I/L) : lisible sur une étiquette. */
const HUMAN_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Comparaison en temps constant (audit L1). */
export const safeEqual = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/**
 * Empreinte HMAC-SHA256 avec une clé serveur : on ne stocke jamais en base
 * le secret d'un device ni son code d'appairage (audit C4, H2).
 */
export const hmac = (value: string): string =>
  createHmac("sha256", env.DEVICE_HMAC_KEY).update(value).digest("hex");

export const generateDeviceId = (): string => randomUUID();

export const generateSecret = (bytes = 32): string => randomBytes(bytes).toString("base64url");

/** Code lisible par un humain, ex. `7K3P-9QXM-4TRD` (60 bits d'entropie pour 12 caractères). */
export const generateHumanCode = (length = 12, groupSize = 4): string => {
  const bytes = randomBytes(length);
  const chars = Array.from(bytes, (byte) => HUMAN_ALPHABET[byte % HUMAN_ALPHABET.length]);
  const groups: string[] = [];
  for (let i = 0; i < chars.length; i += groupSize) {
    groups.push(chars.slice(i, i + groupSize).join(""));
  }
  return groups.join("-");
};

/** Normalise une saisie utilisateur de code : espaces, tirets et minuscules sont tolérés. */
export const normalizeHumanCode = (input: string): string => input.toUpperCase().replace(/[\s-]/g, "");
