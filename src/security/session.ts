import type { CookieOptions, Response } from "express";
import jwt from "jsonwebtoken";
import { parse as parseCookie } from "cookie";
import { env } from "../config/env";
import { pool } from "../config/database";

/**
 * Session utilisateur portée par un cookie HttpOnly (audit M1) :
 * le JWT n'est plus lisible par le JavaScript du front, donc plus volable par XSS.
 * `tv` (token_version) permet de révoquer toutes les sessions d'un compte.
 */
export const SESSION_COOKIE = "mycam_session";
const SESSION_TTL_SECONDS = 24 * 60 * 60;

export type UserRole = "admin" | "user";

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

/** Vérifie le jeton puis recharge l'utilisateur : un compte supprimé ou révoqué perd l'accès immédiatement. */
export const resolveSession = async (token: string | undefined): Promise<SessionUser | null> => {
  if (!token) return null;

  let claims: SessionClaims;
  try {
    claims = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] }) as SessionClaims;
  } catch {
    return null;
  }

  const { rows } = await pool.query<SessionUser & { token_version: number }>(
    `SELECT id, email, firstname, lastname, role, token_version FROM users WHERE id = $1`,
    [Number(claims.sub)]
  );
  const user = rows[0];
  if (!user || user.token_version !== claims.tv) return null;

  const { token_version: _ignored, ...sessionUser } = user;
  return sessionUser;
};

export const sessionTokenFromCookieHeader = (header: string | undefined): string | undefined =>
  header ? parseCookie(header)[SESSION_COOKIE] : undefined;
