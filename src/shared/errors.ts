/**
 * Erreur applicative portant un code stable (traduit en message lisible par le front)
 * et le statut HTTP correspondant. Format de réponse : `{ error: { code, message } }`.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const notFound = (message = "Ressource introuvable.") => new AppError(404, "NOT_FOUND", message);

export const forbidden = (message = "Action non autorisée.") => new AppError(403, "FORBIDDEN", message);

export const unauthenticated = () => new AppError(401, "UNAUTHENTICATED", "Session expirée, reconnectez-vous.");
