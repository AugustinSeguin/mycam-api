#!/usr/bin/env bash
# Purge de l'historique Git des secrets qui ont été commités (audit C1).
#
# Prérequis : pip install git-filter-repo
# 1. Créer secrets-to-purge.txt (ignoré par Git), une valeur par ligne, ex. :
#      <ancienne API_KEY>
#      <ancienne CAMERA_API_KEY>
#      <ancien JWT de routes.http>
#      <mot de passe du proche>
#      <email du proche>
# 2. Lancer ce script depuis la racine du dépôt, sur un clone propre.
# 3. Vérifier, puis : git push --force --all && git push --force --tags
#
# ⚠️ Réécrit l'historique : tout autre clone devra être recloné.
# ⚠️ Purger l'historique ne suffit pas : les secrets doivent AUSSI être régénérés.
set -euo pipefail

if [[ ! -f secrets-to-purge.txt ]]; then
  echo "secrets-to-purge.txt introuvable" >&2
  exit 1
fi

remote_url=$(git remote get-url origin)
sed 's/$/==>***REMOVED***/' secrets-to-purge.txt > /tmp/mycam-replacements.txt
git filter-repo --force --replace-text /tmp/mycam-replacements.txt
rm -f /tmp/mycam-replacements.txt
git remote add origin "$remote_url" 2>/dev/null || true

echo "Historique réécrit. Vérifie avec : git log -p | grep -F -f secrets-to-purge.txt (aucun résultat attendu)"
