# MyCam API

API du système de caméras de surveillance MyCam : comptes, appairage des caméras, relais du direct vidéo,
alertes de mouvement en temps réel.

> Projets liés : [mycam-webapp](https://github.com/AugustinSeguin/mycam-webapp) (application) ·
> [arduino-esp32-cam-AI-thinker](https://github.com/AugustinSeguin/arduino-esp32-cam-AI-thinker) (firmware)

## Technologies

Node.js 22 · TypeScript 5 · Express 4 · Socket.IO 4 · ws 8 · PostgreSQL 16 · zod · pino · Vitest · ESLint/Prettier ·
GitHub Actions · pm2 + Nginx sur VPS OVH.

## Démarrage rapide

```bash
git switch develop
npm ci
docker compose up -d
cp .env.example .env && ./scripts/generate-secrets.sh   # reporter les secrets dans .env
npm run dev:migrate
npm run dev:user:create -- --email moi@test.fr --firstname Moi --lastname Test --admin
npm run dev
```

## Documentation

| Document                                             | Contenu                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)         | composants, organisation du code, flux, données, technologies |
| [docs/DEVELOPPEMENT.md](docs/DEVELOPPEMENT.md)       | installation, débogage local, tests, problèmes fréquents      |
| [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md)           | CI/CD, VPS, Nginx, opérations, sauvegardes                    |
| [docs/API.md](docs/API.md)                           | routes, codes d'erreur, évènements temps réel                 |
| [docs/PROTOCOLE_DEVICE.md](docs/PROTOCOLE_DEVICE.md) | contrat WebSocket avec les caméras                            |

## Branches

`develop` : intégration (CI : vérifications). `main` : production (CI : vérifications + déploiement).
Avant chaque push : `npm run check`.
