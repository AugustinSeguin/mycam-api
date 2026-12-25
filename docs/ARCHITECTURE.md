# Architecture — MyCam API

## Rôle

L'API est le point central du système :

- authentifie les utilisateurs (session en cookie HttpOnly) ;
- gère les caméras et leur appairage aux comptes ;
- reçoit la connexion **sortante** de chaque caméra et relaie son direct vidéo aux spectateurs autorisés ;
- enregistre les alertes de mouvement et les pousse en temps réel à l'application.

```mermaid
flowchart LR
  subgraph Foyer
    CAM[Caméra ESP32-CAM]
  end
  subgraph VPS OVH
    NGINX[Nginx TLS] --> API[API Node.js :3000]
    API --> PG[(PostgreSQL)]
  end
  APP[Application web / PWA]

  CAM -- "WSS /devices/connect<br/>Authorization: Device id:secret" --> NGINX
  APP -- "HTTPS /auth, /cameras<br/>cookie mycam_session" --> NGINX
  APP -- "WSS /socket.io<br/>(alertes, statut)" --> NGINX
```

Un seul processus Node sert trois canaux sur le même port :

| Canal                   | Chemin                                   | Technologie      | Authentification                      |
| ----------------------- | ---------------------------------------- | ---------------- | ------------------------------------- |
| API REST                | `/auth`, `/cameras`, `/admin`, `/health` | Express 4        | cookie `mycam_session` (JWT HS256)    |
| Temps réel utilisateurs | `/socket.io`                             | Socket.IO 4      | même cookie                           |
| Passerelle caméras      | `/devices/connect`                       | WebSocket (`ws`) | `Authorization: Device <id>:<secret>` |

## Organisation du code

Découpage **par fonctionnalité** (`modules/`), chaque module en couches :

```
src/
├── index.ts               point d'entrée : démarre le serveur, arrêt propre
├── server.ts              assemble HTTP + Socket.IO + passerelle caméras
├── app.ts                 application Express (middlewares globaux, routes)
├── config/                env.ts (validation zod), logger.ts (pino), database.ts (pool, transactions)
├── http/                  plomberie HTTP partagée : asyncHandler, errorHandler, middlewares, requestContext
├── shared/                utilitaires sans dépendance métier : AppError, crypto, SlidingWindowLimiter
├── modules/
│   ├── auth/              routes, session (cookie JWT), user.service, user.repository, password
│   ├── cameras/           routes, camera.service (appairage, propriété), repository, schémas, DTO
│   ├── devices/           passerelle WS, hub en mémoire, protocole, service (provisioning, auth), liveStream
│   ├── notifications/     alertes : service (limitation, diffusion), repository
│   ├── push/              notifications push (Web Push / VAPID) : abonnements par appareil, envoi
│   ├── realtime/          Socket.IO utilisateurs (rooms user:<id>)
│   └── admin/             OTA
├── db/                    migrator.ts + migrations/*.sql
├── scripts/               scripts d'administration (CLI)
└── types/express.d.ts     req.user, req.camera
```

### Règles de dépendance

```
routes  →  service  →  repository  →  PostgreSQL
  │           │
  └── http/   └── shared/
```

- **Routes** : validation (zod), autorisation (middlewares), appel du service, mise en forme (DTO). Pas de SQL.
- **Services** : règles métier, transactions (`withTransaction`). Pas d'objet Express.
- **Repositories** : SQL uniquement, paramètres `$1…`, renvoient des objets typés en camelCase.
  Chaque méthode accepte un `Queryable` optionnel pour participer à une transaction.
- **shared/** ne dépend d'aucun module.

### Erreurs

Toute erreur métier est une `AppError(status, code, message)` ; `http/errorHandler.ts` la traduit en
`{ "error": { "code": "...", "message": "..." } }`. Les codes sont stables : le front les traduit (voir `docs/API.md`).
Les erreurs zod deviennent `400 VALIDATION_ERROR`, tout le reste `500 INTERNAL_ERROR` (journalisé).

### État en mémoire

`DeviceHub` (connexions des caméras et spectateurs), les limiteurs de fréquence et les rooms Socket.IO
vivent en mémoire : **l'API doit tourner en une seule instance** (pm2 sans mode cluster). Pour passer à
plusieurs instances : Redis (adaptateur Socket.IO + limiteurs) et routage des caméras par instance.

## Flux principaux

### Appairage d'une caméra

```mermaid
sequenceDiagram
  participant Admin
  participant API
  participant Firmware
  participant App
  Admin->>API: npm run device:provision
  API-->>Admin: camera.json (id, secret, code d'appairage, mot de passe d'AP)
  Admin->>Firmware: prepare_camera.py écrit l'identité (et le Wi-Fi du foyer) en NVS
  opt Caméra offerte « prête à brancher »
    Admin->>API: npm run device:assign --email du proche
  end
  App->>API: POST /cameras/pair { pairingCode, name } (si non associée par l'admin)
  API->>API: HMAC(code) trouvé, aucun membre → l'utilisateur devient propriétaire
  API-->>App: 201 { camera }
```

### Direct vidéo

```mermaid
sequenceDiagram
  participant App
  participant API
  participant Caméra
  Caméra->>API: WSS /devices/connect (secret)
  App->>API: GET /cameras/:id/live (cookie)
  API->>API: utilisateur membre de la caméra ?
  API->>Caméra: {"type":"stream:start"} (1er spectateur)
  loop ~10 images/s
    Caméra->>API: trame binaire JPEG
    API-->>App: partie multipart/x-mixed-replace
  end
  App--xAPI: fermeture
  API->>Caméra: {"type":"stream:stop"} (dernier spectateur)
```

### Alerte de mouvement

Caméra → `{"type":"motion","ts":…}` → `notificationService.recordMotion` (limite : 1 / 5 s et 30 / h par
caméra) → insertion en base → `emitToUsers(membres avec alertes actives, "notification", …)` (app ouverte)
→ `pushService.sendToUsers(mêmes membres, …)` (téléphone, app fermée).

Le push n'est jamais bloquant : envoi en parallèle (`Promise.allSettled`), erreurs journalisées, abonnements
expirés (404 / 410) supprimés. `topic` = `camera-<id>` : une alerte encore en attente est remplacée par la
suivante de la même caméra ; TTL 1 h (une alerte plus vieille n'a plus d'intérêt). Les adresses d'abonnement
sont limitées aux services officiels (FCM, Mozilla, Apple, Windows) : l'API ne peut pas être utilisée pour
appeler une adresse arbitraire. Sans clés VAPID, le push est désactivé (`/push/public-key` → 503) et tout
le reste fonctionne. Changement de mot de passe et « déconnecter tous les appareils » suppriment les
abonnements de l'utilisateur.

## Données

```mermaid
erDiagram
  users ||--o{ user_cameras : "membre"
  cameras ||--o{ user_cameras : ""
  cameras ||--o{ notifications : ""
  users ||--o{ push_subscriptions : "appareils"
  users { int id PK; string email UK; string password "bcrypt"; string role; int token_version }
  cameras { int id PK; uuid device_id UK; char secret_hash "HMAC"; char pairing_code_hash UK; timestamptz last_seen_at; timestamptz revoked_at }
  user_cameras { int user_id PK; int camera_id PK; string role "owner|viewer"; bool alerts_enabled }
  notifications { int id PK; int camera_id FK; string type; string message; timestamp created_at }
  push_subscriptions { int id PK; int user_id FK; string endpoint UK; string p256dh; string auth; timestamptz last_success_at }
```

Le schéma évolue uniquement par **migrations** (`src/db/migrations/00N_*.sql`), appliquées une fois et
dans l'ordre par `npm run db:migrate`. Ne jamais modifier une migration déjà déployée : en ajouter une.

## Sécurité (rappel)

- Secrets validés au démarrage (`config/env.ts`), jamais de valeur par défaut.
- Mots de passe bcrypt (coût 12), anti-énumération, limitation des tentatives.
- Secrets des caméras et codes d'appairage stockés en HMAC-SHA256 (`DEVICE_HMAC_KEY`).
- Accès à une caméra toujours vérifié côté serveur (`requireCameraAccess`, 404 sinon).
- Détails et historique : `AUDIT_SECURITE.md` et `CORRECTIFS.md` à la racine du dossier `cam`.

## Technologies

| Domaine    | Choix                                                      | Pourquoi                                             |
| ---------- | ---------------------------------------------------------- | ---------------------------------------------------- |
| Runtime    | Node.js 22, TypeScript 5 (strict)                          | typage de bout en bout                               |
| HTTP       | Express 4, helmet, cors, express-rate-limit, cookie-parser | standard, simple                                     |
| Validation | zod 4                                                      | schémas = types                                      |
| Temps réel | Socket.IO 4 (utilisateurs), ws 8 (caméras)                 | Socket.IO côté navigateur, WebSocket brut côté ESP32 |
| Base       | PostgreSQL 16, `pg`                                        | relations utilisateurs/caméras                       |
| Sécurité   | bcryptjs, jsonwebtoken, HMAC node:crypto                   |                                                      |
| Logs       | pino (+ pino-pretty en dev)                                | JSON structuré, masquage des secrets                 |
| Tests      | Vitest (unitaires + intégration sur vraie base)            |                                                      |
| Qualité    | ESLint (typescript-eslint), Prettier                       |                                                      |
