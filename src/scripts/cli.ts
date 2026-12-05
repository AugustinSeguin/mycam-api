/** Mini-parseur `--clé valeur` pour les scripts d'administration. */
export const readArgs = (argv = process.argv.slice(2)): Record<string, string> => {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith("--")) continue;
    const value = argv[i + 1];
    args[key.slice(2)] = value && !value.startsWith("--") ? value : "true";
    if (args[key.slice(2)] !== "true") i++;
  }
  return args;
};

export const requireArg = (args: Record<string, string>, name: string): string => {
  const value = args[name];
  if (!value || value === "true") {
    process.stderr.write(`Argument manquant : --${name}\n`);
    process.exit(1);
  }
  return value;
};

/** Message d'erreur lisible pour les scripts (erreurs zod comprises). */
export const describeError = (error: unknown): string => {
  if (error && typeof error === "object" && "issues" in error && Array.isArray(error.issues)) {
    return error.issues.map((issue: { path: unknown[]; message: string }) => `${issue.path.join(".")}: ${issue.message}`).join("\n");
  }
  return error instanceof Error ? error.message : String(error);
};
