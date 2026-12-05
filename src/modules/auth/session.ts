import type { CookieOptions, Response } from "express";
import jwt from "jsonwebtoken";
import { parse as parseCookie } from "cookie";
import { env } from "../../config/env";
import { userRepository, type UserRole } from "./user.repository";

/**
 * Session utilisateur portée par un cookie HttpOnly : le JWT n'est jamais lisible par le
 * JavaScript du front. `tv` (token_version) permet de révoquer toutes les sessions d'un compte.
 */
export const SESSION_COOKIE = "mycam_session";
const SESSION_TTL_SECONDS = 24 * 60 * 60;

export interface SessionUser {
  id: number;
  email: string;
  firstname: string;
  lastname: string;
  role: UserRole;
}

interface SessionClaims {
  sub: string;
  tv: number;
}

const cookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: env.isProduction || env.COOKIE_SAMESITE === "none",
  sameSite: env.COOKIE_SAMESITE,
  path: "/",
});

export const openSession = (res: Response, userId: number, tokenVersion: number): void => {
  const claims: SessionClaims = { sub: String(userId), tv: tokenVersion };
  const token = jwt.sign(claims, env.JWT_SECRET, { algorithm: "HS256", expiresIn: SESSION_TTL_SECONDS });
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: SESSION_TTL_SECONDS * 1000 });
};

export const closeSession = (res: Response): void => {
  res.clearCookie(SESSION_COOKIE, cookieOptions());
};

const verifyToken = (token: string): SessionClaims | null => {
  try {
    return jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] }) as SessionClaims;
  } catch {
    return null;
  }
};

/** Vérifie le jeton puis recharge l'utilisateur : un compte supprimé ou révoqué perd l'accès immédiatement. */
export const resolveSession = async (token: string | undefined): Promise<SessionUser | null> => {
  const claims = token ? verifyToken(token) : null;
  if (!claims) return null;

  const user = await userRepository.findById(Number(claims.sub));
  if (!user || user.tokenVersion !== claims.tv) return null;
  return { id: user.id, email: user.email, firstname: user.firstname, lastname: user.lastname, role: user.role };
};

export const sessionTokenFromCookieHeader = (header: string | undefined): string | undefined =>
  header ? parseCookie(header)[SESSION_COOKIE] : undefined;
