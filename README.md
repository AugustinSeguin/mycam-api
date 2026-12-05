# MyCam API

API Node.js/TypeScript de MyCam : comptes, appairage des caméras, relais du direct vidéo et alertes temps réel.

## Architecture

```
Caméra ESP32 ──WSS sortant (Authorization: Device id:secret)──▶ /devices/connect
                                                                  │ deviceHub
Application ──HTTPS + cookie de session HttpOnly──▶ /auth, /cameras ─┘
            ◀──Socket.IO (cookie)── alertes, statut en ligne
```

- `src/config` : configuration validée au démarrage (`env.ts`), PostgreSQL, logger.
- `src/security` : session (cookie JWT), HMAC, comparaisons en temps constant.
- `src/http` : routes Express, middlewares (authentification, accès caméra, validation, rate limiting).
- `src/devices` : passerelle WebSocket des caméras et relais MJPEG.
- `src/realtime` : Socket.IO vers l'application.
- `src/services` : logique métier (utilisateurs, caméras, alertes).
- `src/db/migrations` : migrations SQL versionnées.

## Démarrage

```bash
cp .env.example .env
./scripts/generate-secrets.sh   # coller JWT_SECRET, DEVICE_HMAC_KEY, DB_PASSWORD dans .env
npm ci
npm run dev:migrate
npm run dev
```

## Administration (sur le VPS, après `npm run build`)

| Commande | Rôle |
|----------|------|
| `npm run db:migrate` | Applique les migrations |
| `npm run user:create -- --email a@b.fr --firstname A --lastname B [--admin]` | Crée un compte (mot de passe demandé, saisie masquée) |
| `npm run -s device:provision -- --api-url https://api.mycam.cleanascode.fr > config.h` | Provisionne une caméra : `config.h` du firmware + étiquette |
| `npm run device:revoke -- --device-id <uuid>` | Révoque une caméra |

## Routes

| Méthode | Route | Accès |
|---------|-------|-------|
| POST | `/auth/login` | public, limité à 10 échecs / 15 min |
| POST | `/auth/logout` | — |
| GET | `/auth/me` | session |
| PUT | `/auth/password` | session (révoque les autres sessions) |
| POST | `/auth/logout-all` | session |
| GET | `/cameras` | session |
| POST | `/cameras/pair` | session, limité à 10 / h |
| PATCH | `/cameras/:id` | membre (nom : propriétaire) |
| DELETE | `/cameras/:id` | membre |
| GET | `/cameras/:id/notifications` | membre |
| GET | `/cameras/:id/live` | membre (MJPEG) |
| POST | `/admin/cameras/:id/ota` | administrateur |
| WSS | `/devices/connect` | caméra (secret propre) |

Erreurs : `{ "error": { "code": "CAMERA_OFFLINE", "message": "…" } }`.

## Nginx (extrait)

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;          # direct MJPEG
    proxy_read_timeout 1h;        # WebSockets des caméras
}
```

## Migration depuis la v1

La migration `002` supprime les anciennes caméras (identifiées par une `cam_key` partagée). Pour chaque caméra : `device:provision`, reflasher avec le nouveau `config.h`, puis l'ajouter dans l'application avec son code d'appairage.
