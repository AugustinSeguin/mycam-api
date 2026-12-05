export interface SlidingWindowOptions {
  /** Délai minimal entre deux évènements acceptés pour une même clé. */
  minIntervalMs: number;
  /** Nombre maximal d'évènements acceptés sur la fenêtre. */
  maxEvents: number;
  windowMs: number;
  /** Horloge injectable pour les tests. */
  now?: () => number;
}

/**
 * Limiteur en mémoire à fenêtre glissante, par clé (ex. une caméra).
 * Suffisant pour une instance unique de l'API ; à remplacer par Redis si l'API passe à plusieurs instances.
 */
export class SlidingWindowLimiter<Key> {
  private readonly history = new Map<Key, number[]>();
  private readonly now: () => number;

  constructor(private readonly options: SlidingWindowOptions) {
    this.now = options.now ?? Date.now;
  }

  /** Retourne true et enregistre l'évènement s'il respecte les limites. */
  tryAcquire(key: Key): boolean {
    const now = this.now();
    const recent = (this.history.get(key) ?? []).filter((at) => now - at < this.options.windowMs);
    const last = recent.at(-1);
    const tooSoon = last !== undefined && now - last < this.options.minIntervalMs;
    const accepted = !tooSoon && recent.length < this.options.maxEvents;

    if (accepted) recent.push(now);
    if (recent.length > 0) this.history.set(key, recent);
    else this.history.delete(key);
    return accepted;
  }
}
