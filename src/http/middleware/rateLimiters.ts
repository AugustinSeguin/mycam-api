import rateLimit from "express-rate-limit";

const tooMany = (message: string) => ({ error: { code: "TOO_MANY_REQUESTS", message } });

/** Anti-bruteforce sur la connexion (audit H3) : clé = IP + email visé. */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${req.ip}|${String(req.body?.email ?? "").toLowerCase()}`,
  message: tooMany("Trop de tentatives. Réessayez dans 15 minutes."),
});

/** Les codes d'appairage sont devinables par force brute sans limite (audit H2). */
export const pairingLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: tooMany("Trop de tentatives d'ajout de caméra. Réessayez plus tard."),
});

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: tooMany("Trop de requêtes."),
});
