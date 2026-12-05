import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { pool } from "../config/database";
import { userService } from "../services/userService";
import { describeError, readArgs, requireArg } from "./cli";

/**
 * Création de compte réservée à l'administrateur (audit C4 / AUTH-03) :
 * remplace la route publique /auth/register protégée par une clé embarquée.
 *
 *   npm run user:create -- --email a@b.fr --firstname Jean --lastname Dupont [--admin]
 *
 * Le mot de passe est demandé de façon interactive (jamais en argument : il finirait dans l'historique du shell).
 */
const askPassword = async (): Promise<string> => {
  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, callback) {
      if (!muted) process.stderr.write(chunk);
      callback();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  const question = rl.question("Mot de passe initial (≥ 12 caractères, saisie masquée) : ");
  muted = true;
  const password = await question;
  rl.close();
  process.stderr.write("\n");
  return password;
};

const main = async (): Promise<void> => {
  const args = readArgs();
  const user = await userService.create({
    email: requireArg(args, "email"),
    firstname: requireArg(args, "firstname"),
    lastname: requireArg(args, "lastname"),
    password: await askPassword(),
    role: args.admin === "true" ? "admin" : "user",
  });
  process.stderr.write(`Compte créé : #${user.id} ${user.email} (${user.role})\n`);
};

main()
  .catch((error) => {
    process.stderr.write(`Échec : ${describeError(error)}\n`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
