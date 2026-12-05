import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "../config/database";
import { AppError } from "../http/errors";
import type { SessionUser, UserRole } from "../security/session";

const BCRYPT_COST = 12;
/** Hash factice : le temps de réponse est le même que l'email existe ou non (anti-énumération). */
const DUMMY_HASH = bcrypt.hashSync("mycam-timing-equalizer", BCRYPT_COST);

/** Longueur plutôt que complexité (recommandation ANSSI/NIST, audit H3). */
export const passwordSchema = z
  .string()
  .min(12, "Le mot de passe doit contenir au moins 12 caractères.")
  .max(128, "Le mot de passe est trop long.");

export const emailSchema = z.string().trim().toLowerCase().email().max(255);

const newUserSchema = z.object({
  email: emailSchema,
  firstname: z.string().trim().min(1).max(100),
  lastname: z.string().trim().min(1).max(100),
  password: passwordSchema,
  role: z.enum(["admin", "user"]),
});

interface UserRow extends SessionUser {
  password: string;
  token_version: number;
}

const toSessionUser = ({ password: _p, token_version: _t, ...user }: UserRow): SessionUser => user;

export const userService = {
  async create(input: z.input<typeof newUserSchema>): Promise<SessionUser> {
    const data = newUserSchema.parse(input);
    const hash = await bcrypt.hash(data.password, BCRYPT_COST);
    try {
      const { rows } = await pool.query<UserRow>(
        `INSERT INTO users (email, firstname, lastname, password, role)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, email, firstname, lastname, role, password, token_version`,
        [data.email, data.firstname, data.lastname, hash, data.role satisfies UserRole]
      );
      return toSessionUser(rows[0]);
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new AppError(409, "EMAIL_TAKEN", "Cet email est déjà utilisé.");
      }
      throw error;
    }
  },

  /** Retourne l'utilisateur et sa version de jeton, ou null si les identifiants sont faux. */
  async verifyCredentials(email: string, password: string): Promise<{ user: SessionUser; tokenVersion: number } | null> {
    const { rows } = await pool.query<UserRow>(
      `SELECT id, email, firstname, lastname, role, password, token_version FROM users WHERE email = $1`,
      [email]
    );
    const row = rows[0];
    const matches = await bcrypt.compare(password, row?.password ?? DUMMY_HASH);
    if (!row || !matches) return null;
    return { user: toSessionUser(row), tokenVersion: row.token_version };
  },

  /** Change le mot de passe et révoque toutes les autres sessions (token_version + 1). */
  async changePassword(userId: number, currentPassword: string, newPassword: string): Promise<number> {
    const { rows } = await pool.query<{ password: string }>(`SELECT password FROM users WHERE id = $1`, [userId]);
    if (!rows[0] || !(await bcrypt.compare(currentPassword, rows[0].password))) {
      throw new AppError(400, "WRONG_PASSWORD", "Mot de passe actuel incorrect.");
    }
    const hash = await bcrypt.hash(passwordSchema.parse(newPassword), BCRYPT_COST);
    const updated = await pool.query<{ token_version: number }>(
      `UPDATE users SET password = $1, token_version = token_version + 1 WHERE id = $2 RETURNING token_version`,
      [hash, userId]
    );
    return updated.rows[0].token_version;
  },

  async revokeAllSessions(userId: number): Promise<void> {
    await pool.query(`UPDATE users SET token_version = token_version + 1 WHERE id = $1`, [userId]);
  },
};
