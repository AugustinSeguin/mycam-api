import { z } from "zod";
import { AppError } from "../../shared/errors";
import { hashPassword, passwordPolicy, verifyPassword } from "./password";
import { userRepository, type UserRecord } from "./user.repository";
import type { SessionUser } from "./session";

export const emailSchema = z.string().trim().toLowerCase().email().max(255);

const newUserSchema = z.object({
  email: emailSchema,
  firstname: z.string().trim().min(1).max(100),
  lastname: z.string().trim().min(1).max(100),
  password: passwordPolicy,
  role: z.enum(["admin", "user"]),
});

export type NewUserInput = z.input<typeof newUserSchema>;

export const toSessionUser = ({ id, email, firstname, lastname, role }: UserRecord): SessionUser => ({
  id,
  email,
  firstname,
  lastname,
  role,
});

const isUniqueViolation = (error: unknown) => (error as { code?: string }).code === "23505";

export const userService = {
  async create(input: NewUserInput): Promise<SessionUser> {
    const data = newUserSchema.parse(input);
    try {
      const user = await userRepository.insert({
        email: data.email,
        firstname: data.firstname,
        lastname: data.lastname,
        role: data.role,
        passwordHash: await hashPassword(data.password),
      });
      return toSessionUser(user);
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError(409, "EMAIL_TAKEN", "Cet email est déjà utilisé.");
      throw error;
    }
  },

  /** Retourne l'utilisateur et sa version de jeton, ou null si les identifiants sont faux. */
  async verifyCredentials(
    email: string,
    password: string,
  ): Promise<{ user: SessionUser; tokenVersion: number } | null> {
    const user = await userRepository.findByEmail(email);
    if (!(await verifyPassword(password, user?.passwordHash)) || !user) return null;
    return { user: toSessionUser(user), tokenVersion: user.tokenVersion };
  },

  /** Change le mot de passe et révoque toutes les sessions. Retourne la nouvelle version de jeton. */
  async changePassword(userId: number, currentPassword: string, newPassword: string): Promise<number> {
    const user = await userRepository.findById(userId);
    if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
      throw new AppError(400, "WRONG_PASSWORD", "Mot de passe actuel incorrect.");
    }
    return userRepository.updatePassword(userId, await hashPassword(passwordPolicy.parse(newPassword)));
  },

  revokeAllSessions: (userId: number): Promise<void> => userRepository.incrementTokenVersion(userId),
};
