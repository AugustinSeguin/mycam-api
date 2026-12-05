#!/usr/bin/env bash
# Génère des secrets aléatoires pour le .env (audit C1, M7).
# Usage : ./scripts/generate-secrets.sh >> .env   (puis supprimer les anciennes lignes)
set -euo pipefail
echo "JWT_SECRET=$(openssl rand -base64 48 | tr -d '\n')"
echo "DEVICE_HMAC_KEY=$(openssl rand -base64 48 | tr -d '\n')"
echo "DB_PASSWORD=$(openssl rand -base64 32 | tr -d '\n/+=')"
