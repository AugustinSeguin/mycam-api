# Déploiement — MyCam API

## Vue d'ensemble

| Élément         | Valeur                                                                     |
| --------------- | -------------------------------------------------------------------------- |
| Serveur         | VPS OVH (`ssh ovh`, utilisateur `ubuntu`)                                  |
| URL publique    | `https://api.mycam.cleanascode.fr`                                         |
| Processus       | pm2, application `my-camera-api` (`dist/index.js`), **une seule instance** |
| Écoute          | `127.0.0.1:3000` (jamais exposé directement)                               |
| Entrée publique | Nginx (TLS Let's Encrypt) → `127.0.0.1:3000`                               |
| Base            | PostgreSQL 16 sur le VPS, utilisateur dédié `mycam_app`                    |
| Dossier         | secret GitHub `VPS_TARGET_PATH_API` (ex. `/var/www/mycam-api`)             |

## Branches et CI/CD

```
feature/… ──PR──▶ develop ──PR──▶ main ──▶ déploiement automatique
```

`.github/workflows/deploy.yml` :

| Évènement              | Étapes                                                                                                               |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------- |
| PR, push sur `develop` | `npm ci` → audit des dépendances → `npm run check` (avec PostgreSQL de service) → build                              |
| push sur `main`        | idem, puis copie de `dist/` + `package*.json` sur le VPS → `npm ci --omit=dev` → `npm run db:migrate` → `pm2 reload` |

`.github/workflows/secrets-scan.yml` : gitleaks sur chaque push (bloque un secret commité).

Secrets GitHub requis (dépôt > Settings > Secrets and variables > Actions) :
`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_PORT`, `VPS_TARGET_PATH_API`.
Protéger l'environnement `production` (Settings > Environments) pour exiger une validation manuelle si souhaité.

## Première installation sur le VPS

```bash
ssh ovh
# PostgreSQL
sudo -u postgres psql -c "CREATE USER mycam_app WITH PASSWORD '<mot de passe généré>';"
sudo -u postgres psql -c "CREATE DATABASE mycam_db OWNER mycam_app;"
# vérifier que PostgreSQL n'écoute qu'en local (listen_addresses = 'localhost')

# Application
sudo mkdir -p /var/www/mycam-api && sudo chown ubuntu: /var/www/mycam-api
cd /var/www/mycam-api && nano .env      # modèle : .env.example, NODE_ENV=production
npm i -g pm2 && pm2 startup             # redémarrage automatique au boot
```

`.env` de production (valeurs à générer avec `scripts/generate-secrets.sh`) :

```
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
DB_HOST=localhost
DB_NAME=mycam_db
DB_USER=mycam_app
DB_PASSWORD=…
JWT_SECRET=…
DEVICE_HMAC_KEY=…          # ⚠️ la changer invalide toutes les caméras provisionnées
CLIENT_URL=https://app.mycam.cleanascode.fr
COOKIE_SAMESITE=strict
TRUST_PROXY_HOPS=1
FIRMWARE_BASE_URL=https://api.mycam.cleanascode.fr/firmware/
LOG_LEVEL=info
VAPID_PUBLIC_KEY=…         # notifications push : npm run push:keys (une seule fois)
VAPID_PRIVATE_KEY=…        # ⚠️ les changer désabonne tous les téléphones
```

Les clés VAPID sont générées automatiquement par `deployer-mycam.sh` (étape 3) si elles manquent.
`VAPID_SUBJECT` est facultatif (par défaut : `CLIENT_URL`).

### Nginx

```nginx
server {
    server_name api.mycam.cleanascode.fr;
    listen 443 ssl;   # certificats gérés par certbot

    location /firmware/ {                 # binaires OTA (facultatif)
        alias /var/www/mycam-firmware/;
    }

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;     # WebSockets (Socket.IO + caméras)
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;                        # direct MJPEG sans latence
        proxy_read_timeout 1h;                      # connexions longues des caméras
    }
}
```

`sudo nginx -t && sudo systemctl reload nginx`

## Opérations courantes (sur le VPS, dans le dossier de l'API)

| Besoin                   | Commande                                                                                  |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| État / logs              | `pm2 status`, `pm2 logs my-camera-api`                                                    |
| Redémarrer               | `pm2 reload my-camera-api`                                                                |
| Appliquer les migrations | `npm run db:migrate`                                                                      |
| Créer un compte          | `npm run user:create -- --email … --firstname … --lastname …`                             |
| Provisionner une caméra  | `npm run -s device:provision -- --api-url https://api.mycam.cleanascode.fr > camera.json` |
| Associer à un proche     | `npm run device:assign -- --device-id <uuid> --email … [--name Salon]`                    |
| Révoquer une caméra      | `npm run device:revoke -- --device-id <uuid>`                                             |
| Santé                    | `curl -s https://api.mycam.cleanascode.fr/health`                                         |
| Clés push (une fois)     | `npm run -s push:keys >> .env && pm2 reload my-camera-api --update-env`                   |

Préparer une caméra à offrir (identité, association au proche, écriture dans la caméra, étiquette) :
procédure complète dans `iot/docs/DEPLOIEMENT.md`. Récupérer l'identité sur le PC sans la laisser sur le VPS :

```bash
ssh ovh 'cd /var/www/mycam-api && npm run -s device:provision -- --api-url https://api.mycam.cleanascode.fr' \
  > camera.json   # contient le secret de la caméra : à supprimer après la préparation
```

## Sauvegardes

```bash
# /etc/cron.daily/mycam-backup
pg_dump -U mycam_app mycam_db | gzip > /var/backups/mycam/mycam_$(date +%F).sql.gz
find /var/backups/mycam -mtime +14 -delete
```

## Retour arrière

1. `git revert` du commit fautif sur `main` → redéploiement automatique.
2. Une migration ne se « dé-applique » pas : écrire une migration corrective.
3. En urgence : `pm2 stop my-camera-api` (les caméras continuent d'enregistrer sur leur carte SD).
