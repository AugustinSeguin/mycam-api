import { pool, type Queryable } from "../../config/database";

export type UserRole = "admin" | "user";

export interface UserRecord {
  id: number;
  email: string;
  firstname: string;
  lastname: string;
  role: UserRole;
  passwordHash: string;
  tokenVersion: number;
}

export interface NewUser {
  email: string;
  firstname: string;
  lastname: string;
  passwordHash: string;
  role: UserRole;
}

const USER_COLUMNS = `id, email, firstname, lastname, role, password AS "passwordHash", token_version AS "tokenVersion"`;

/** Accès SQL à la table `users`. Aucune règle métier ici. */
export const userRepository = {
  async findById(id: number, db: Queryable = pool): Promise<UserRecord | null> {
    const { rows } = await db.query<UserRecord>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [id]);
    return rows[0] ?? null;
  },

  async findByEmail(email: string, db: Queryable = pool): Promise<UserRecord | null> {
    const { rows } = await db.query<UserRecord>(`SELECT ${USER_COLUMNS} FROM users WHERE email = $1`, [email]);
    return rows[0] ?? null;
  },

  /** @throws erreur PostgreSQL 23505 si l'email existe déjà. */
  async insert(user: NewUser, db: Queryable = pool): Promise<UserRecord> {
    const { rows } = await db.query<UserRecord>(
      `INSERT INTO users (email, firstname, lastname, password, role)
       VALUES ($1, $2, $3, $4, $5) RETURNING ${USER_COLUMNS}`,
      [user.email, user.firstname, user.lastname, user.passwordHash, user.role],
    );
    return rows[0];
  },

  /** Remplace le hash et incrémente la version de jeton (révoque les sessions). Retourne la nouvelle version. */
  async updatePassword(id: number, passwordHash: string, db: Queryable = pool): Promise<number> {
    const { rows } = await db.query<{ tokenVersion: number }>(
      `UPDATE users SET password = $1, token_version = token_version + 1
       WHERE id = $2 RETURNING token_version AS "tokenVersion"`,
      [passwordHash, id],
    );
    return rows[0].tokenVersion;
  },

  async incrementTokenVersion(id: number, db: Queryable = pool): Promise<void> {
    await db.query(`UPDATE users SET token_version = token_version + 1 WHERE id = $1`, [id]);
  },
};
