import { userService } from "../modules/auth/user.service";
import { askHidden, readArgs, requireArg, runScript } from "./cli";

/**
 * Création de compte (réservée à l'administrateur, pas de route d'inscription publique).
 *
 *   npm run user:create -- --email a@b.fr --firstname Jean --lastname Dupont [--admin]
 *
 * Le mot de passe est demandé de façon masquée (jamais en argument : il finirait dans l'historique du shell).
 */
runScript(async () => {
  const args = readArgs();
  const user = await userService.create({
    email: requireArg(args, "email"),
    firstname: requireArg(args, "firstname"),
    lastname: requireArg(args, "lastname"),
    password: await askHidden("Mot de passe initial (≥ 12 caractères, saisie masquée) : "),
    role: args.get("admin") === "true" ? "admin" : "user",
  });
  process.stderr.write(`Compte créé : #${user.id} ${user.email} (${user.role})\n`);
});
