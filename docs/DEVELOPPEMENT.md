# Développement local — MyCam API

## Prérequis

- Node.js **22** (`node -v`)
- Docker (pour PostgreSQL) — ou un PostgreSQL 16 local
- VS Code recommandé (extensions proposées à l'ouverture : ESLint, Prettier, Vitest, REST Client)

## Démarrer

```bash
git switch develop
npm ci
docker compose up -d                 # PostgreSQL : mycam_db (dev) + mycam_test (tests) sur :5432
cp .env.example .env                 # valeurs de dev déjà alignées sur le docker-compose
./scripts/generate-secrets.sh        # copier JWT_SECRET et DEVICE_HMAC_KEY dans .env
npm run dev:migrate                  # crée le schéma
npm run dev:user:create -- --email moi@test.fr --firstname Moi --lastname Test --admin
npm run dev                          # API sur http://127.0.0.1:3000, rechargement à chaud
```

Vérification : `curl http://127.0.0.1:3000/health` → `{"status":"ok"}`.

Pour lancer le front contre cette API : `CLIENT_URL=http://localhost:5173` et `COOKIE_SAMESITE=lax` dans `.env`
(valeurs par défaut de `.env.example`), puis `VITE_API_URL=http://localhost:3000` côté front.

## Scripts npm

| Commande                                                               | Rôle                                                               |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `npm run dev`                                                          | API en mode watch (tsx)                                            |
| `npm run check`                                                        | typecheck + lint + format + tests : **à lancer avant chaque push** |
| `npm test` / `npm run test:watch`                                      | tests Vitest (nécessitent la base `mycam_test`)                    |
| `npm run lint` / `npm run format`                                      | ESLint / Prettier                                                  |
| `npm run build`                                                        | compile dans `dist/` (+ copie des migrations SQL)                  |
| `npm run dev:migrate`                                                  | migrations sur la base du `.env`                                   |
| `npm run dev:user:create -- …`                                         | créer un compte                                                    |
| `npm run -s dev:device:provision -- --api-url https://… > camera.json` | provisionner une caméra de test                                    |

## Déboguer

### Points d'arrêt dans VS Code

`.vscode/launch.json` fournit :

- **API : lancer en debug** — démarre `src/index.ts` avec le `.env`, points d'arrêt dans le TypeScript ;
- **API : tests (fichier courant)** — exécute le fichier de test ouvert sous le débogueur ;
- **Script admin : provisionner une caméra (local)**.

Hors VS Code : `node --inspect --import tsx src/index.ts` puis `chrome://inspect`.

### Journaux

- `LOG_LEVEL=debug` dans `.env` pour plus de détails (alertes ignorées par limitation, sockets…).
- En dev les logs sont lisibles (pino-pretty) ; en production ce sont des lignes JSON :
  `pm2 logs my-camera-api | npx pino-pretty`.
- Cookies, mots de passe et secrets sont masqués automatiquement (`[redacted]`).

### Tester les routes à la main

`http/routes.http` (extension REST Client) : copier `http/.env.example` en `http/.env`. Le cookie de session
est conservé entre les requêtes.

### Simuler une caméra sans matériel

```bash
npm run -s dev:device:provision -- --api-url https://localhost > /tmp/camera.json
# code d'appairage : jq -r .pairingCode /tmp/camera.json (à saisir dans l'app), ou :
#   npm run dev:device:assign -- --device-id $(jq -r .deviceId /tmp/camera.json) --email moi@test.fr
DEVICE_ID=$(jq -r .deviceId /tmp/camera.json) DEVICE_SECRET=$(jq -r .deviceSecret /tmp/camera.json) node -e '
const WebSocket = require("ws");
const ws = new WebSocket("ws://127.0.0.1:3000/devices/connect", { headers: { Authorization: `Device ${process.env.DEVICE_ID}:${process.env.DEVICE_SECRET}` } });
ws.on("open", () => { console.log("connectée"); ws.send(JSON.stringify({ type: "motion" })); });
ws.on("message", (m) => console.log("commande", m.toString()));'
```

Pour simuler un direct, envoyer des JPEG en
binaire après `stream:start` — les tests d'intégration (`test/integration/api.test.ts`) en donnent un exemple complet.

### Tester avec une vraie caméra (réseau local)

Firmware `esp32cam-lan` (WebSocket en clair vers une IP privée uniquement) : voir
`arduino-esp32-cam-AI-thinker/docs/DEVELOPPEMENT.md`. Côté API, dans `.env` :

```bash
HOST=0.0.0.0                          # joignable par la caméra et le téléphone (et non plus seulement 127.0.0.1)
CLIENT_URL=http://<IP-du-PC>:5173     # le front est alors ouvert via l'IP, y compris sur le PC
COOKIE_SAMESITE=lax
TRUST_PROXY_HOPS=0                    # pas de Nginx devant l'API en local
```

Côté front : `VITE_API_URL=http://<IP-du-PC>:3000`. Les notifications système ne fonctionnent pas en `http://IP`
(le navigateur exige HTTPS) : c'est normal en local.

### Inspecter la base

```bash
docker compose exec postgres psql -U mycam_app mycam_db
\dt                                   -- tables
SELECT * FROM schema_migrations;      -- migrations appliquées
SELECT id, name, device_id, last_seen_at, revoked_at FROM cameras;
```

## Problèmes fréquents

| Symptôme                                            | Cause / solution                                                                                                                     |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `Configuration invalide : JWT_SECRET…` au démarrage | `.env` incomplet : voir `.env.example`, secrets ≥ 32 caractères                                                                      |
| `ECONNREFUSED 127.0.0.1:5432`                       | `docker compose up -d`                                                                                                               |
| Tests : `database "mycam_test" does not exist`      | volume créé avant le script d'init : `docker compose down -v && docker compose up -d`                                                |
| Le front reçoit 401 juste après la connexion        | cookie non envoyé : `COOKIE_SAMESITE=lax` en dev, front et API sur `localhost` (pas `127.0.0.1` d'un côté et `localhost` de l'autre) |
| Erreur CORS dans le navigateur                      | `CLIENT_URL` doit être exactement l'origine du front (schéma + hôte + port)                                                          |
| `429 TOO_MANY_REQUESTS` en testant                  | limiteurs en mémoire : redémarrer l'API                                                                                              |
| La caméra simulée reçoit 401                        | `DEVICE_HMAC_KEY` changé depuis le provisioning, ou caméra révoquée                                                                  |

## Conventions

- Branches : `develop` (intégration) ← branches `feature/…` ; `main` = production (déploiement automatique).
- Un module = un dossier `modules/<nom>` ; SQL uniquement dans les `*.repository.ts`.
- Toute nouvelle route : schéma zod + middleware d'accès + test d'intégration.
- Toute évolution du schéma : nouvelle migration `00N_description.sql`.
- Toute évolution du protocole des caméras : `device.protocol.ts` + `docs/PROTOCOLE_DEVICE.md` + firmware.
