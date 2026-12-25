#!/bin/bash
# Double-clic sur Mac : lance la caisse et l'ouvre dans le navigateur.
cd "$(dirname "$0")" || exit 1
url="http://localhost:${PORT:-4300}"
stop() { echo "$1"; read -r -p "Appuyez sur Entrée pour fermer."; exit 1; }

if curl -sf "$url/api/commerces" >/dev/null; then open "$url"; exit; fi
command -v npm >/dev/null || stop "Node.js manque. Installez-le depuis https://nodejs.org, puis recommencez."
if [ ! node_modules/.package-lock.json -nt package-lock.json ]; then
  echo "Installation, une minute environ..."
  npm ci --no-audit --no-fund || stop "L'installation a échoué. Vérifiez la connexion internet."
fi
echo "La caisse démarre. Gardez cette fenêtre ouverte : la fermer arrête la caisse."
npm start -- --ouvrir || stop "La caisse s'est arrêtée."
