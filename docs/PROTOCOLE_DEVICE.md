# Protocole caméra ↔ API

Contrat partagé entre `src/modules/devices/device.protocol.ts` (API) et
`iot/CameraWebServer/app_device_client.cpp` (firmware). **Toute modification doit être faite des deux côtés.**

## Connexion

```
GET wss://api.mycam.cleanascode.fr/devices/connect
Authorization: Device <DEVICE_ID>:<DEVICE_SECRET>
```

- `DEVICE_ID` : UUID ; `DEVICE_SECRET` : 43 caractères base64url. Générés par `device:provision`.
- Refus : réponse HTTP `401` avant l'upgrade (identifiants faux ou caméra révoquée).
- Une nouvelle connexion du même device remplace l'ancienne (code de fermeture `4000 replaced`).
- Caméra révoquée pendant la connexion : fermeture `4001 revoked` (au plus 1 min après).
- L'API envoie un ping WebSocket toutes les 30 s ; sans pong, la connexion est coupée.
- Le firmware se reconnecte toutes les 5 s et envoie ses propres pings (15 s).
- Le TLS est vérifié par la caméra avec les autorités racines ISRG X1/X2 : l'heure doit être synchronisée (NTP).

## Caméra → API

| Type        | Format                                                  | Effet                              |
| ----------- | ------------------------------------------------------- | ---------------------------------- |
| `hello`     | `{"type":"hello","firmware":"2.1.0"}`                   | enregistre présence + version      |
| `heartbeat` | `{"type":"heartbeat"}` (toutes les 60 s)                | présence (`last_seen_at`)          |
| `motion`    | `{"type":"motion","ts":<unix s>}` (`ts` facultatif)     | alerte (limitée à 1 / 5 s, 30 / h) |
| image       | trame **binaire** JPEG (commence par `FF D8`), ≤ 200 ko | relayée aux spectateurs            |

Tout autre message est ignoré (journalisé en `warn`).

## API → caméra

| Type           | Format                                              | Attendu                                                  |
| -------------- | --------------------------------------------------- | -------------------------------------------------------- |
| `stream:start` | `{"type":"stream:start"}`                           | envoyer des images (~10/s)                               |
| `stream:stop`  | `{"type":"stream:stop"}`                            | arrêter l'envoi                                          |
| `ota`          | `{"type":"ota","url":"https://…","sha256":"<hex>"}` | télécharger, vérifier l'empreinte, installer, redémarrer |
