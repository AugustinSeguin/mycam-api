import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { pool } from "../config/database";

/** Erreur d'usage d'un script : message affiché tel quel, sans pile. */
export class UsageError extends Error {}

/** Mini-parseur `--clé valeur` / `--drapeau` pour les scripts d'administration. */
export const readArgs = (argv = process.argv.slice(2)): Map<string, string> => {
  const args = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    const hasValue = next !== undefined && !next.startsWith("--");
    args.set(key, hasValue ? next : "true");
    if (hasValue) i++;
  }
  return args;
};

export const requireArg = (args: Map<string, string>, name: string): string => {
  const value = args.get(name);
  if (!value || value === "true") throw new UsageError(`Argument manquant : --${name}`);
  return value;
};

/** Message d'erreur lisible (erreurs zod comprises). */
export const describeError = (error: unknown): string => {
  if (error && typeof error === "object" && "issues" in error && Array.isArray(error.issues)) {
    return error.issues
      .map((issue: { path: unknown[]; message: string }) => `${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
  }
  return error instanceof Error ? error.message : String(error);
};

/** Exécute un script d'administration : erreurs lisibles, code de sortie, fermeture du pool. */
export const runScript = (main: () => Promise<void>): void => {
  main()
    .catch((error) => {
      process.stderr.write(`Échec : ${describeError(error)}\n`);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
};

/** Saisie masquée (mot de passe) sur le terminal. */
export const askHidden = async (prompt: string): Promise<string> => {
  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, callback) {
      if (!muted) process.stderr.write(chunk);
      callback();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  const answer = rl.question(prompt);
  muted = true;
  const value = await answer;
  rl.close();
  process.stderr.write("\n");
  return value;
};
